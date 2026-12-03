import { z } from "zod";
import {
  datasetSchema,
  studyValueSchema,
  type Project,
  type Study,
  type StudyValue,
} from "./domain";
import { buildStudyPlan, isProvided } from "./study-plan";
import { evaluateCandidates } from "./study-evaluate";
import { randomGenerator } from "./numbers";
import { exploreSamples } from "./sampling";
import { observedPosterior } from "./observed-sampling";
import {
  conditionedGroups,
  independentDraws,
  inputDistributionSchema,
  moments,
  morrisDesign,
  wilson,
} from "./uncertainty";
import type { ResponseModel } from "./study-model";

const settingsSchema = z.object({
  allowPartialPosterior: z.boolean().optional(),
  source: z.enum([
    "independent",
    "empirical",
    "posterior",
    "posterior-observed",
  ]),
  analysis: z.enum(["propagation", "morris"]),
  inputs: z.record(z.string(), inputDistributionSchema),
  vary: z.array(z.string()).max(100),
  outputs: z.array(z.string()).min(1).max(100),
  rules: z.array(z.string()).max(200),
  count: z.number().int().min(1).max(5000),
  trajectories: z.number().int().min(2).max(100),
  seed: z.number().int().min(0).max(0xffffffff),
  base: z.record(z.string(), studyValueSchema),
  dataset: datasetSchema.optional(),
});
export type AnalysisSettings = z.input<typeof settingsSchema>;

export function analyseStudy(
  study: Study,
  models: ResponseModel[],
  payload: unknown,
) {
  const settings = settingsSchema.parse(payload);
  const plan = buildStudyPlan(study);
  const selectedRules = plan.constraints.filter((rule) =>
    settings.rules.includes(rule.definition.id),
  );
  const provided = study.snapshot.variables.filter((v) =>
    isProvided(study, v.id),
  );
  if (provided.some((v) => settings.base[v.id] === undefined))
    throw new Error("Set a base value for each model input.");
  if (
    settings.outputs.some(
      (id) => !models.some((model) => model.variable.id === id),
    )
  )
    throw new Error("Choose outputs covered by the fitted response model.");
  const missing = new Set(["", ...study.snapshot.missingTokens]);
  const random = randomGenerator(settings.seed);
  let rows: Record<string, StudyValue>[], posteriorSupport: number | undefined;
  let steps: ReturnType<typeof morrisDesign>["steps"] = [];
  if (settings.source === "independent") {
    const inputs = Object.fromEntries(
      provided.map((v) => [
        v.id,
        settings.inputs[v.id] ?? {
          kind: "fixed" as const,
          value: settings.base[v.id],
        },
      ]),
    );
    if (settings.analysis === "morris") {
      ({ rows, steps } = morrisDesign(
        inputs,
        settings.trajectories,
        settings.seed,
      ));
      if (rows.length > 12000)
        throw new Error("Reduce the number of screening trajectories.");
    } else rows = independentDraws(inputs, settings.count, settings.seed);
  } else {
    if (settings.analysis === "morris")
      throw new Error("Morris screening requires independent inputs.");
    const variables = provided.filter((v) => settings.vary.includes(v.id));
    if (!variables.length)
      throw new Error("Select at least one input to vary.");
    const dataset = settings.dataset;
    if (
      settings.source === "empirical" ||
      settings.source === "posterior-observed"
    ) {
      if (!dataset || dataset.hash !== study.sourceHash)
        throw new Error("Attach the study's CSV.");
      const read = (index: number) =>
        Object.fromEntries(
          variables.flatMap((v) => {
            const raw = dataset.rows[index][Number(v.columnId.slice(1))];
            const value =
              v.representation === "categorical" ? raw : Number(raw);
            return raw === undefined ||
              missing.has(raw) ||
              (typeof value === "number" && !Number.isFinite(value))
              ? []
              : [[v.id, value]];
          }),
        );
      let indices: number[];
      if (settings.source === "posterior-observed") {
        const joint = {
          targetIds: study.targetIds,
          shape: study.shape,
          posterior: study.posterior,
          prior: [],
        };
        const distribution = observedPosterior(
          study.snapshot as Project,
          dataset,
          joint,
        );
        posteriorSupport = distribution.mass;
        if (distribution.mass < 1 - 1e-9 && !settings.allowPartialPosterior)
          throw new Error(
            "Some posterior cells have no observed rows. Confirm sampling from the supported subset to continue.",
          );
        indices = distribution.draw(settings.count, settings.seed);
      } else
        indices = Array.from({ length: settings.count }, () =>
          Math.floor(random() * dataset.rows.length),
        );
      rows = indices.map((index) => {
        const row = { ...settings.base };
        for (const v of variables) delete row[v.id];
        return { ...row, ...read(index) };
      });
    } else {
      if (
        !study.groupId ||
        variables.some((v) => !study.targetIds.includes(v.id))
      )
        throw new Error(
          "Posterior sampling requires a saved query with every varied input as a target.",
        );
      const joint = {
        targetIds: study.targetIds,
        shape: study.shape,
        posterior: study.posterior,
        prior: [],
      };
      const samples = exploreSamples(
        study.snapshot as Project,
        study.groupId,
        joint,
        { count: settings.count, seed: settings.seed, bounds: {} },
      );
      rows = samples.rows.map((sample) => ({
        ...settings.base,
        ...Object.fromEntries(
          variables.map((v) => {
            const value = sample[joint.targetIds.indexOf(v.id)];
            return [
              v.id,
              v.representation === "categorical"
                ? v.states[v.stateLabels.indexOf(String(value))]
                : value,
            ];
          }),
        ),
      }));
    }
  }
  const dataset = settings.dataset;
  const support = new Map(
    provided.map((v) => {
      let low = Infinity,
        high = -Infinity;
      const categories = new Set<string>();
      for (const row of dataset?.rows ?? []) {
        const raw = row[Number(v.columnId.slice(1))];
        if (raw === undefined || missing.has(raw)) continue;
        if (v.representation === "categorical") {
          categories.add(raw);
          continue;
        }
        const value = Number(raw);
        if (Number.isFinite(value)) {
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      }
      return [v.id, { low, high, categories }];
    }),
  );
  const predictions = evaluateCandidates(rows, models, selectedRules, [], {
    stopOnViolation: false,
  });
  const results = predictions.map((prediction, index) => {
    const row = rows[index];
    const outputs = Object.fromEntries(
      settings.outputs.flatMap((id) =>
        prediction.outputs[id] === undefined
          ? []
          : [[id, prediction.outputs[id]]],
      ),
    );
    const status =
      provided.some(({ id }) => row[id] === undefined) ||
      Object.keys(outputs).length < settings.outputs.length ||
      prediction.outcomes.some((outcome) => outcome.status === "Unevaluable")
        ? "Unevaluable"
        : prediction.status;
    const outside = dataset
      ? provided
          .filter(({ id }) => {
            const value = row[id],
              range = support.get(id)!;
            return typeof value === "number"
              ? value < range.low || value > range.high
              : typeof value === "string" && !range.categories.has(value);
          })
          .map(({ label }) => label)
      : [];
    return {
      inputs: row,
      outputs,
      status,
      outside,
      outcomes: prediction.outcomes,
    };
  });
  const valid = results.filter((row) => row.status !== "Unevaluable");
  const pass = wilson(
    valid.filter((row) => row.status === "Pass").length,
    valid.length,
  );
  const violations = selectedRules.map(({ definition }) => {
    const outcomes = results.flatMap((row) =>
      row.outcomes.filter(
        (outcome) =>
          outcome.id === definition.id && outcome.status !== "Unevaluable",
      ),
    );
    return {
      id: definition.id,
      estimate: wilson(
        outcomes.filter((row) => row.status === "Violated").length,
        outcomes.length,
      ),
    };
  });
  const output = settings.outputs.map((id) => {
    const categorical: Record<string, number> = Object.create(null);
    const numbers = results.flatMap(({ outputs }) => {
      const value = outputs[id];
      if (typeof value === "string")
        categorical[value] = (categorical[value] ?? 0) + 1;
      return typeof value === "number" ? [value] : [];
    });
    return { id, summary: moments(numbers), categorical };
  });
  const effects = settings.outputs.flatMap((response) => {
    const groups = new Map<string, number[]>();
    for (const step of steps) {
      const a = results[step.from].outputs[response],
        b = results[step.to].outputs[response];
      if (typeof a !== "number" || typeof b !== "number") continue;
      const values = groups.get(step.id) ?? [];
      values.push((b - a) / step.delta);
      groups.set(step.id, values);
    }
    return [...groups].map(([id, values]) => ({
      id,
      response,
      meanAbsolute: moments(values.map(Math.abs))!.mean,
      spread: moments(values)!.sd,
      count: values.length,
    }));
  });
  const conditional =
    settings.source === "independent"
      ? []
      : settings.vary.flatMap((id) =>
          settings.outputs.map((response) => ({
            id,
            response,
            groups: conditionedGroups(
              study,
              id,
              rows,
              (i) => results[i].outputs[response],
              (i) => results[i].status,
            ),
          })),
        );
  return {
    results,
    valid: valid.length,
    pass,
    violations,
    output,
    effects: effects.sort(
      (a, b) =>
        a.response.localeCompare(b.response) || b.meanAbsolute - a.meanAbsolute,
    ),
    conditional,
    posteriorSupport,
  };
}

export type AnalysisResult = ReturnType<typeof analyseStudy>;
