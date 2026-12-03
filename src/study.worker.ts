import {
  studySchema,
  migrateStudyConstraints,
  datasetSchema,
  validateProject,
  resolveEvidence,
  variableSchema,
  studyValueSchema,
  type StudyValue,
  type Dataset,
  type Study,
} from "./domain";
import { encode } from "./processing";
import { infer } from "./engine";
import {
  checkStudy,
  fullDomainStudy,
  diagnosticProbabilities,
  selectRegions,
  studyObservedCounts,
} from "./study";
import {
  fitResponse,
  fitStudyWithValidation,
  surrogateFitKey,
  type ResponseModel,
} from "./study-model";
import { searchStudy } from "./study-search";
import { shortlist, shortlistCandidates } from "./study-shortlist";
import { analyseStudy } from "./study-analysis";
import { buildStudyPlan } from "./study-plan";

import { z } from "zod";
import { MAX_VISUAL_SAMPLES } from "./sampling";

const samplingFit = z.object({
  key: z.string(),
  datasetHash: z.string(),
  dataset: datasetSchema.optional(),
  missingTokens: z.array(z.string()),
  predictors: z.array(variableSchema).min(1).max(100),
  outputs: z.array(variableSchema).min(1).max(100),
});
let sampleModels: { key: string; models: ResponseModel[] } | undefined;
type FittedStudy = ReturnType<typeof fitStudyWithValidation> & {
  modelKey: string;
  revision: string;
};
let fitted: (FittedStudy & { key: string }) | undefined;
let auxiliaryFit: FittedStudy | undefined;
function getAnalysisFit(
  study: Study,
  dataset: Dataset,
  progress: (update: unknown) => void,
) {
  const modelKey = modelKeyFor(study);
  if (fitted?.modelKey === modelKey) return fitted;
  if (auxiliaryFit?.modelKey === modelKey) return auxiliaryFit;
  return (auxiliaryFit = {
    ...fitStudyWithValidation(study, dataset, (current, total) =>
      progress({ current, total }),
    ),
    modelKey,
    revision: crypto.randomUUID(),
  });
}
function modelKeyFor(study: ReturnType<typeof studySchema.parse>) {
  const plan = buildStudyPlan(study);
  return JSON.stringify([
    study.sourceHash,
    study.snapshot.missingTokens,
    study.validationSeed,
    study.designIdColumn,
    plan.models.map(({ response, predictors, estimator }) => [
      response,
      predictors,
      estimator,
    ]),
    plan.constraints.map(({ definition }) => definition),
  ]);
}
self.onmessage = async ({ data }) => {
  const { id, op, payload } = data;
  const progress = (update: unknown) =>
    self.postMessage({ id, progress: update });
  try {
    if (op === "sampling-fit") {
      const fit = samplingFit.parse(payload);
      if (fit.dataset && fit.dataset.hash !== fit.datasetHash)
        throw new Error("Reattach the matching project dataset.");
      const models: ResponseModel[] = [];
      const reports = fit.outputs.map((output) => {
        try {
          const key = surrogateFitKey(
            output,
            fit.predictors,
            fit.missingTokens,
            fit.datasetHash,
          );
          const cached = fitted?.models.find((model) => model.fitKey === key);
          if (!cached && !fit.dataset)
            throw new Error("Attach the CSV to fit this output.");
          const model =
            cached ??
            fitResponse(
              fit.dataset!,
              output,
              fit.predictors,
              fit.missingTokens,
            );
          models.push(model);
          return {
            id: output.id,
            reused: !!cached,
            validation: model.validation,
          };
        } catch (error) {
          return { id: output.id, error: (error as Error).message };
        }
      });
      sampleModels = { key: fit.key, models };
      self.postMessage({ id, result: reports });
      return;
    }
    if (op === "sampling-predict") {
      const input = z
        .object({
          key: z.string(),
          rows: z
            .array(z.record(z.string(), studyValueSchema))
            .max(MAX_VISUAL_SAMPLES),
        })
        .parse(payload);
      if (!sampleModels || sampleModels.key !== input.key)
        throw new Error("Fit surrogates for this sample before predicting.");
      const result = Object.fromEntries(
        sampleModels.models.map((model) => [
          model.variable.id,
          model.predict(input.rows),
        ]),
      );
      self.postMessage({ id, result });
      return;
    }
    const study = migrateStudyConstraints(studySchema.parse(payload.study));
    let result: unknown;
    if (op === "counts") {
      const dataset = datasetSchema.parse(payload.dataset);
      if (study.sourceHash !== dataset.hash)
        throw new Error("Attach the study dataset first.");
      result = studyObservedCounts(study, dataset);
    } else if (op === "diagnostic") {
      const url = new URL(payload.engineUrl);
      if (url.origin !== self.location.origin)
        throw new Error("The inference engine must load locally.");
      const { createInProcessBN } = (await import(
        /* @vite-ignore */ url.href
      )) as typeof import("jsagrum");
      result = await diagnosticProbabilities(study, async (snapshot) => {
        const project = validateProject(snapshot);
        return await infer(
          project,
          resolveEvidence(project),
          [],
          createInProcessBN,
          project.queryGroups,
        );
      });
    } else if (op === "fit") {
      fitted = undefined;
      const dataset = datasetSchema.parse(payload.dataset);
      checkStudy(study, dataset);
      const fit = fitStudyWithValidation(study, dataset, (current, total) =>
        progress({ current, total }),
      );
      fitted = {
        ...fit,
        key: payload.key,
        modelKey: modelKeyFor(study),
        revision: crypto.randomUUID(),
      };
      result = { report: fit.report, revision: fitted.revision };
    } else if (op === "uncertainty") {
      const dataset = datasetSchema.parse(payload.dataset);
      checkStudy(study, dataset, false);
      const fit = getAnalysisFit(study, dataset, progress);
      result = {
        ...analyseStudy(study, fit.models, payload),
        report: fit.report,
        fittedRevision: fit.revision,
      };
    } else if (op === "shortlist") {
      const settings = z
        .object({
          dataset: datasetSchema,
          count: z.number().int().min(1).max(200),
          seed: z.number().int().min(0).max(0xffffffff),
          domain: z.enum(["full", "reduced"]),
        })
        .parse(payload);
      checkStudy(study, settings.dataset, false);
      const domain =
        settings.domain === "full" ? fullDomainStudy(study) : study;
      const { retained } = selectRegions(domain);
      if (!retained.length)
        throw new Error("No eligible regions for the selected domain.");
      const { models } = getAnalysisFit(study, settings.dataset, progress);
      const budget = Math.max(
        retained.length,
        Math.min(4096, Math.max(512, settings.count * 15)),
      );
      const pool = shortlistCandidates(
        domain,
        retained,
        models,
        budget,
        settings.seed,
      );
      result = {
        pool: pool.length,
        designs: shortlist(study, settings.dataset, pool, settings.count),
      };
    } else if (op === "search") {
      if (!fitted || fitted.key !== payload.key)
        throw new Error("Fit the surrogates for the current setup first.");
      const settings = z
        .object({
          domain: z.enum(["full", "reduced", "paired"]),
          budget: z.number().int().min(1).max(12000),
          seed: z.number().int().min(0).max(0xffffffff),
        })
        .parse(payload);
      const full = fullDomainStudy(study);
      const reduced =
        settings.domain === "full" ? [] : selectRegions(study).retained;
      if (settings.domain !== "full" && (!study.groupId || !reduced.length))
        throw new Error("Choose a query with eligible retained regions.");
      if (settings.domain !== "full" && settings.budget < reduced.length)
        throw new Error(
          "Budget must allow at least one evaluation per retained region.",
        );
      const models = fitted.models;
      const run = (domain: "full" | "reduced") => {
        const output = searchStudy(
          domain === "full" ? full : study,
          domain === "full" ? selectRegions(full).retained : reduced,
          models,
          progress,
          settings.budget,
          settings.seed,
        );
        output.domain = domain;
        if (domain === "full" && reduced.length) {
          const indices = new Set(reduced.map((cell) => cell.index));
          const targets = study.targetIds.map((id) =>
            study.snapshot.variables.find((v) => v.id === id)!,
          );
          function inRetained(inputs: Record<string, StudyValue>) {
            try {
              const index = targets.reduce(
                (index, v, axis) =>
                  index * study.shape[axis] + encode(v, String(inputs[v.id])),
                0,
              );
              return indices.has(index);
            } catch {
              return false;
            }
          }
          for (const design of output.designs)
            design.outsideRetained = !inRetained(design.inputs);
        }
        return output;
      };
      result = (
        settings.domain === "paired"
          ? (["full", "reduced"] as const)
          : [settings.domain]
      ).map(run);
    } else throw new Error("Unknown study operation.");
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({
      id,
      error: (error as Error).message,
      code: "STUDY_ERROR",
    });
  }
};
