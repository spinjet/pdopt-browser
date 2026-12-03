import type { Dataset, Study, StudyValue } from "./domain";
import { randomGenerator } from "./numbers";
import { shuffle } from "./data-columns";
import { buildStudyPlan } from "./study-plan";
import { evaluateCandidates } from "./study-evaluate";
import type { ResponseModel } from "./study-model";
import type { StudyRegion, StudyDesign } from "./study";
import { selectRegions, fullDomainStudy } from "./study";
import { encode } from "./processing";

export function shortlist(
  study: Study,
  dataset: Dataset,
  pool: StudyDesign[],
  count: number,
) {
  const dimensions = selectRegions(fullDomainStudy(study)).retained[0]?.bounds;
  if (!dimensions) throw new Error("Define design bounds before shortlisting.");
  const axes = study.snapshot.variables.filter((v) =>
    Object.hasOwn(dimensions, v.id),
  );
  const seen = new Set<string>();
  const key = (row: StudyValue[]) => JSON.stringify(row);
  function vector(inputs: Record<string, StudyValue>) {
    return axes.map((v) => inputs[v.id]);
  }
  const missing = new Set(["", ...study.snapshot.missingTokens]);
  const observed = dataset.rows.flatMap((row) => {
    try {
      return [
        axes.map((v) => {
          const raw = row[Number(v.columnId.slice(1))];
          if (raw === undefined || missing.has(raw))
            throw new Error("Missing value");
          encode(v, raw);
          return v.representation === "categorical" ? raw : Number(raw);
        }),
      ];
    } catch {
      return [];
    }
  });
  if (!observed.length)
    throw new Error("No complete observed designs for these input variables.");
  for (const row of observed) seen.add(key(row));

  function distance(a: StudyValue[], b: StudyValue[]) {
    let squared = 0;
    for (const [i, axis] of axes.entries()) {
      const bounds = dimensions[axis.id];
      const diff =
        axis.representation === "categorical"
          ? Number(a[i] !== b[i])
          : "min" in bounds && bounds.max > bounds.min
            ? (Number(a[i]) - Number(b[i])) / (bounds.max - bounds.min)
            : typeof a[i] === "number" &&
                "values" in bounds &&
                bounds.values.length > 1
              ? (Number(a[i]) - Number(b[i])) /
                (Number(bounds.values.at(-1)) - Number(bounds.values[0]))
              : Number(a[i] !== b[i]);
      squared += diff * diff;
    }
    return Math.sqrt(squared / axes.length);
  }

  const candidates = pool.flatMap((row) => {
    if (!row.predicted.feasible) return [];
    const values = vector(row.inputs);
    const hash = key(values);
    if (seen.has(hash)) return [];
    seen.add(hash);
    const nearest = observed.reduce(
      (best, previous) => Math.min(best, distance(previous, values)),
      Infinity,
    );
    return [{ row, values, nearest, score: nearest }];
  });
  const selected = [];
  while (selected.length < count && candidates.length) {
    let best = 0;
    for (let i = 1; i < candidates.length; i++)
      if (candidates[i].score > candidates[best].score) best = i;
    const [pick] = candidates.splice(best, 1);
    selected.push({ ...pick.row, nearestObserved: pick.nearest });
    for (const candidate of candidates)
      candidate.score = Math.min(
        candidate.score,
        distance(candidate.values, pick.values),
      );
  }
  return selected;
}

export function shortlistCandidates(
  study: Study,
  regions: StudyRegion[],
  models: ResponseModel[],
  budget: number,
  seed: number,
): StudyDesign[] {
  const plan = buildStudyPlan(study);
  const random = randomGenerator(seed);
  const fixed = Object.fromEntries(
    Object.entries(study.nodes).flatMap(([id, node]) =>
      node.role === "fixed" && node.value !== undefined
        ? [[id, node.value]]
        : [],
    ),
  );
  const pool = regions.flatMap((region, order) => {
    const count =
      Math.floor(budget / regions.length) +
      Number(order < budget % regions.length);
    const axes = Object.entries(region.bounds).map(([id, dimension]) => {
      const values = Array.from({ length: count }, (_, i) => {
        if ("values" in dimension)
          return dimension.values[i % dimension.values.length];
        const fraction = (i + random()) / count;
        return dimension.min * (1 - fraction) + dimension.max * fraction;
      });
      return [id, shuffle(values, random)] as const;
    });
    return Array.from({ length: count }, (_, i) => ({
      region: region.index,
      inputs: {
        ...fixed,
        ...Object.fromEntries(axes.map(([id, values]) => [id, values[i]])),
      },
    }));
  });
  const predictions = evaluateCandidates(
    pool.map(({ inputs }) => inputs),
    models,
    plan.constraints,
    plan.objectives.map(({ id }) => id),
    { stopOnViolation: false },
  );
  return pool.map((entry, i) => ({
    ...entry,
    id: "pool-" + (i + 1),
    predicted: predictions[i],
  }));
}
