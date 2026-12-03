import { z } from "zod";
import { ModelError } from "./engine";
import { validateProject as validateV2 } from "./legacy-v2";
import { nextUp } from "./numbers";
export const LIMITS = {
  fileBytes: 100 * 1024 * 1024,
  states: 64,
  cptCells: 1_000_000,
  totalCells: 5_000_000,
  rows: 1_000_000,
  columns: 500,
};
const finite = z.number().finite();
export const binBoundsSchema = z.object({
  lower: z.enum(["observed", "zero", "custom", "unbounded"]),
  upper: z.enum(["observed", "custom", "unbounded"]),
  min: finite.optional(),
  max: finite.optional(),
});
export type BinBounds = z.infer<typeof binBoundsSchema>;
export const variableSchema = z.object({
  id: z.uuid(),
  label: z.string().min(1).max(200),
  columnId: z.string(),
  unmappedColumn: z.string().min(1).optional(),
  representation: z.enum(["categorical", "finiteNumeric", "discretised"]),
  states: z.array(z.string()).min(2).max(LIMITS.states),
  stateLabels: z
    .array(z.string().trim().min(1).max(200))
    .min(2)
    .max(LIMITS.states),
  displayDecimals: z.number().int().min(0).max(12),
  parameterMode: z.enum(["learned", "uniform"]),
  binning: z
    .object({
      method: z.enum(["manual", "equalWidth", "quantile"]),
      cuts: z.array(finite).max(63),
      requestedBins: z.number().int().min(2).max(64),
      fittedRange: z.tuple([finite, finite]),
      algorithmVersion: z.literal("1"),
      closure: z.literal("leftClosed"),
      bounds: binBoundsSchema.optional(),
    })
    .optional(),
  position: z.object({ x: finite, y: finite }),
});
export const cptSchema = z.object({
  variableId: z.string(),
  parentIds: z.array(z.string()),
  values: z.array(finite).max(LIMITS.cptCells),
  counts: z.array(z.number().int().nonnegative()).max(LIMITS.cptCells),
  rowCounts: z.array(z.number().int().nonnegative()),
  signature: z.string(),
  origin: z.enum(["mle", "dirichlet", "uniform"]),
  alphaPerCell: finite.nonnegative(),
  datasetHash: z.string(),
  trainedAt: z.string(),
});
export const evidenceValueSchema = z.union([
  z.number().int().nonnegative(),
  z.object({
    kind: z.literal("states"),
    states: z.array(z.number().int().nonnegative()).min(1).max(64),
  }),
  z.object({
    kind: z.literal("threshold"),
    operator: z.enum(["gte", "gt", "lt", "lte"]),
    value: z.number().finite(),
  }),
]);
export type EvidenceValue = z.infer<typeof evidenceValueSchema>;
export const evidenceSchema = z.record(z.string(), evidenceValueSchema);
export const queryGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  targetIds: z.array(z.string()).max(100),
  evidence: evidenceSchema.optional(),
  savedEvidence: evidenceSchema.optional(),
  evidenceReview: z.record(z.string(), z.string()).optional(),
});
export type QueryGroup = z.infer<typeof queryGroupSchema>;
export const resultSchema = z.object({
  prior: z.record(
    z.string(),
    z.array(
      z
        .number()
        .min(0)
        .max(1 + 1e-10),
    ),
  ),
  posterior: z.record(
    z.string(),
    z.array(
      z
        .number()
        .min(0)
        .max(1 + 1e-10),
    ),
  ),
  groups: z.record(
    z.string(),
    z.object({
      targetIds: z.array(z.string()),
      shape: z.array(z.number().int()),
      prior: z.array(
        z
          .number()
          .min(0)
          .max(1 + 1e-10),
      ),
      posterior: z.array(
        z
          .number()
          .min(0)
          .max(1 + 1e-10),
      ),
    }),
  ),
});
const projectCoreSchema = z.object({
  schemaVersion: z.union([
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(7),
  ]),
  id: z.string(),
  example: z.literal("cantilever").optional(),
  name: z.string().min(1).max(200),
  variables: z.array(variableSchema).max(100),
  edges: z
    .array(
      z.object({
        id: z.string(),
        source: z.string(),
        target: z.string(),
        sourceHandle: z.enum(["left", "right", "top", "bottom"]).optional(),
        targetHandle: z.enum(["left", "right", "top", "bottom"]).optional(),
      }),
    )
    .max(1000),
  cpts: z.array(cptSchema).max(100),
  evidence: evidenceSchema,
  queryGroups: z.array(queryGroupSchema).max(100),
  dataset: z
    .object({
      name: z.string(),
      hash: z.string(),
      rowCount: z.number().int().nonnegative(),
      headers: z.array(z.string()),
      delimiter: z.string(),
      embeddedCsv: z.string().optional(),
    })
    .optional(),
  missingTokens: z.array(z.string()).max(100),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const studyValueSchema = z.union([finite, z.string()]);
const studyLimitOptions = [
  z.object({
    kind: z.literal("numeric"),
    operator: z.enum(["lt", "lte", "gt", "gte"]),
    value: finite,
  }),
  z.object({
    kind: z.literal("categories"),
    values: z.array(z.string()).max(LIMITS.states),
  }),
  z.object({
    kind: z.literal("states"),
    states: z.array(z.number().int().nonnegative()).max(LIMITS.states),
  }),
] as const;
export const designConstraintSchema = z.object({ id: z.string().min(1) }).and(
  z.union([
    ...studyLimitOptions.map((rule) =>
      rule.extend({ variableId: z.string().min(1) }),
    ),
    z.object({
      kind: z.literal("expression"),
      expression: z.string().trim().min(1).max(2000),
    }),
  ]),
);
export type DesignConstraint = z.infer<typeof designConstraintSchema>;
export const studyNodeSchema = z.object({
  role: z.enum(["unused", "input", "fixed", "response"]),
  min: finite.optional(),
  max: finite.optional(),
  categories: z.array(z.string()).max(LIMITS.states).optional(),
  value: studyValueSchema.optional(),
  objective: z.enum(["min", "max"]).optional(),
  constraint: z.union(studyLimitOptions).optional(),
  predictorMode: z.enum(["direct", "parents"]).optional(),
  extraPredictors: z.array(z.string()).max(100).optional(),
  estimator: z
    .enum(["forest", "linear", "quadratic", "gaussian-process"])
    .optional(),
  predictors: z.array(z.string()).max(100).optional(),
});
export const studySchema = z.object({
  id: z.uuid(),
  groupId: z.string(),
  notation: z.string(),
  modelRevision: z.number().int().nonnegative(),
  sourceHash: z.string().optional(),
  snapshot: projectCoreSchema,
  targetIds: z.array(z.string()).max(12),
  shape: z.array(z.number().int().positive()).max(12),
  posterior: z.array(finite.min(0).max(1)).min(1).max(4096),
  coverage: finite.gt(0).max(1),
  nodes: z.record(z.string(), studyNodeSchema),
  constraints: z.array(designConstraintSchema).max(200).optional(),
  analysisOutputs: z.array(z.string()).max(100).optional(),
  validationSeed: z.number().int().min(0).max(0xffffffff).optional(),
  designIdColumn: z
    .number()
    .int()
    .min(0)
    .max(LIMITS.columns - 1)
    .optional(),
});
const runValues = z.record(z.string(), studyValueSchema);
const runStatus = z.enum(["Pass", "Violated", "Unevaluable"]);
const outcomesSchema = z.object({
  id: z.string(),
  status: runStatus,
  values: runValues,
  margin: finite.optional(),
  reason: z.string().optional(),
});
export const savedStudyRunSchema = z.object({
  domain: z.enum(["full", "reduced"]),
  evaluationBudget: z.number().int().positive().max(12000),
  searchSeed: z.number().int().nonnegative(),
  summary: z.object({
    feasible: z.number().int().nonnegative(),
    violated: z.number().int().nonnegative(),
    unevaluable: z.number().int().nonnegative(),
  }),
  designs: z
    .array(
      z.object({
        id: z.string(),
        region: z.number().int().nonnegative(),
        inputs: runValues,
        outsideRetained: z.boolean().optional(),
        predicted: z.object({
          outputs: runValues,
          status: runStatus,
          feasible: z.boolean(),
          pareto: z.boolean(),
          margins: z.record(z.string(), finite),
          outcomes: z.array(outcomesSchema),
          reason: z.string().optional(),
          uncertainty: z.record(z.string(), finite),
        }),
      }),
    )
    .max(12000),
});
const studyArchiveSchema = z.object({
  version: z.literal(1),
  id: z.uuid(),
  created: z.iso.datetime(),
  problem: studySchema,
  modelRevision: z.uuid(),
  runs: z.array(savedStudyRunSchema).min(1).max(2),
});
export const analyticsTableSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(200),
  seed: z.number().int().optional(),
  datasetHash: z.string().optional(),
  provenance: z.string().optional(),
  axes: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        categories: z.array(z.string()).optional(),
        origin: z
          .enum(["observed", "sampled", "predicted", "fixed", "derived"])
          .optional(),
      }),
    )
    .min(1)
    .max(500),
  rows: z.array(z.object({ id: z.string(), values: runValues })).max(12000),
});
export type AnalyticsTable = z.infer<typeof analyticsTableSchema>;
export const projectSchema = projectCoreSchema.extend({
  schemaVersion: z.literal(7),
  probabilityDecimalPlaces: z.number().int().min(0).max(8).optional(),
  heatmapPalette: z
    .enum([
      "Blues",
      "Greens",
      "Greys",
      "teal",
      "viridis",
      "cividis",
      "plasma",
      "magma",
      "coolwarm",
      "RdBu",
    ])
    .optional(),
  savedResults: z
    .array(
      z.object({
        id: z.string(),
        modelHash: z.string().regex(/^[a-f0-9]{64}$/),
        queryKey: z.string(),
        result: resultSchema,
      }),
    )
    .max(100)
    .optional(),
  study: studySchema.optional(),
  studyArchives: z.array(studyArchiveSchema).max(100).optional(),
  analyticsTables: z.array(analyticsTableSchema).max(100).optional(),
});
export type Study = z.infer<typeof studySchema>;
/** An explicit empty list means all constraints were removed by the engineer. */
export function migrateStudyConstraints(study: Study) {
  study.constraints ??= Object.entries(study.nodes).flatMap(
    ([variableId, node]) =>
      node.constraint
        ? [{ ...node.constraint, variableId, id: "legacy-" + variableId }]
        : [],
  );
  for (const node of Object.values(study.nodes)) delete node.constraint;
  return study;
}
export type StudyNode = z.infer<typeof studyNodeSchema>;
export type StudyValue = z.infer<typeof studyValueSchema>;
export type Variable = z.infer<typeof variableSchema>;
export type Cpt = z.infer<typeof cptSchema>;
export type Project = z.infer<typeof projectSchema>;
export const datasetSchema = z.object({
  name: z.string(),
  hash: z.string(),
  headers: z.array(z.string()).max(LIMITS.columns),
  rows: z.array(z.array(z.string())).max(LIMITS.rows),
  delimiter: z.string(),
  csv: z.string(),
  profiles: z.array(
    z.object({
      missing: z.number(),
      unique: z.number(),
      numeric: z.boolean(),
      suggestedRepresentation: z
        .enum(["categorical", "discretised"])
        .optional(),
      values: z.array(z.string()),
    }),
  ),
});
export type Dataset = z.infer<typeof datasetSchema>;
export function emptyProject(): Project {
  return {
    schemaVersion: 7,
    id: crypto.randomUUID(),
    name: "Untitled network",
    variables: [],
    edges: [],
    cpts: [],
    evidence: {},
    queryGroups: [],
    missingTokens: [""],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
export function parents(p: Project, id: string) {
  return p.edges
    .filter((e) => e.target === id)
    .map((e) => e.source)
    .sort();
}
export function signature(p: Project, id: string) {
  return JSON.stringify([
    id,
    p.variables.find((v) => v.id === id)?.states,
    parents(p, id).map((x) => [x, p.variables.find((v) => v.id === x)?.states]),
    p.variables.find((v) => v.id === id)?.parameterMode,
  ]);
}
export function cyclicNodes(p: Project): string[] {
  // Strongly connected components: include every cyclic component, not descendants.
  let index = 0;
  const indices = new Map<string, number>(),
    low = new Map<string, number>(),
    stack: string[] = [],
    on = new Set<string>(),
    bad: string[] = [];
  function visit(id: string) {
    indices.set(id, index);
    low.set(id, index++);
    stack.push(id);
    on.add(id);
    for (const e of p.edges.filter((e) => e.source === id)) {
      if (!indices.has(e.target)) {
        visit(e.target);
        low.set(id, Math.min(low.get(id)!, low.get(e.target)!));
      } else if (on.has(e.target))
        low.set(id, Math.min(low.get(id)!, indices.get(e.target)!));
    }
    if (low.get(id) === indices.get(id)) {
      const component: string[] = [];
      let x;
      do {
        x = stack.pop()!;
        on.delete(x);
        component.push(x);
      } while (x !== id);
      if (
        component.length > 1 ||
        p.edges.some((e) => e.source === id && e.target === id)
      )
        bad.push(...component);
    }
  }
  p.variables.forEach((v) => {
    if (!indices.has(v.id)) visit(v.id);
  });
  return bad;
}
export function cptSize(p: Project, id: string) {
  let n = p.variables.find((v) => v.id === id)!.states.length;
  for (const parent of parents(p, id)) {
    n *= p.variables.find((v) => v.id === parent)!.states.length;
    if (n > LIMITS.cptCells)
      throw new ModelError(
        "RESOURCE_LIMIT",
        "CPT exceeds 1,000,000 cells. Reduce parents or states.",
      );
  }
  return n;
}
export function defaultStateLabels(states: string[]): string[] {
  const seen = new Set<string>();
  return states.map((state, i) => {
    const base = state.trim().slice(0, 200) || `State ${i + 1}`;
    let label = base,
      n = 2;
    while (seen.has(label)) {
      const suffix = ` (${n++})`;
      label = base.slice(0, 200 - suffix.length) + suffix;
    }
    seen.add(label);
    return label;
  });
}
export function validateProject(input: unknown): Project {
  if (
    input &&
    typeof input === "object" &&
    "schemaVersion" in input &&
    (input.schemaVersion === 1 || input.schemaVersion === 2)
  ) {
    const old = validateV2(input);
    return validateProject({
      ...old,
      schemaVersion: 3,
      edges: old.edges.map((e) => ({
        ...e,
        sourceHandle: "right",
        targetHandle: "left",
      })),
    });
  }
  if (
    input &&
    typeof input === "object" &&
    "schemaVersion" in input &&
    (input.schemaVersion === 3 ||
      input.schemaVersion === 4 ||
      input.schemaVersion === 5 ||
      input.schemaVersion === 6)
  )
    input = { ...input, schemaVersion: 7 };
  if (
    input &&
    typeof input === "object" &&
    !("probabilityDecimalPlaces" in input) &&
    "significantDigits" in input
  ) {
    const legacy = z
      .number()
      .int()
      .min(1)
      .max(8)
      .safeParse(input.significantDigits);
    if (legacy.success)
      input = { ...input, probabilityDecimalPlaces: legacy.data };
  }
  const p = projectSchema.parse(input),
    ids = new Set(p.variables.map((v) => v.id));
  if (ids.size !== p.variables.length)
    throw new Error("Duplicate variable IDs.");
  if (new Set(p.queryGroups.map((g) => g.id)).size !== p.queryGroups.length)
    throw new Error("Duplicate query group IDs.");
  for (const g of p.queryGroups) {
    if (
      new Set(g.targetIds).size !== g.targetIds.length ||
      g.targetIds.some((id) => !ids.has(id))
    )
      throw new Error("Invalid query group targets.");
    if (Object.keys(g.evidenceReview ?? {}).some((id) => !ids.has(id)))
      throw new Error("Invalid variable in query evidence review.");
  }
  for (const v of p.variables) {
    if (
      v.stateLabels.length !== v.states.length ||
      new Set(v.stateLabels).size !== v.stateLabels.length
    )
      throw new Error("State display names must be nonblank and unique.");
    if (
      v.representation === "finiteNumeric" &&
      v.states.some(
        (s, i) =>
          !Number.isFinite(Number(s)) ||
          String(Number(s)) !== s ||
          (i > 0 && Number(s) <= Number(v.states[i - 1])),
      )
    )
      throw new Error(
        "Finite numeric states must be canonical numbers in increasing order.",
      );
    if (v.binning?.bounds) {
      const { bounds, cuts, fittedRange } = v.binning;
      const { lower, upper, min, max } = bounds;
      if (
        (lower === "unbounded") !== (min === undefined) ||
        (upper === "unbounded") !== (max === undefined) ||
        (lower === "zero" && min !== 0) ||
        (lower === "observed" && min !== fittedRange[0]) ||
        (upper === "observed" && max !== fittedRange[1]) ||
        (min !== undefined && cuts.some((c) => c <= min)) ||
        (max !== undefined && cuts.some((c) => c > max))
      )
        throw new Error(`Invalid bin bounds for ${v.label}.`);
    }
    if (v.binning && v.binning.fittedRange[0] > v.binning.fittedRange[1])
      throw new Error("Invalid fitted numeric range.");
    if (new Set(v.states).size !== v.states.length)
      throw new Error("Duplicate states.");
    if (
      v.representation === "discretised" &&
      (!v.binning || v.states.length !== v.binning.cuts.length + 1)
    )
      throw new Error("Invalid discretisation states.");
    if (v.binning?.cuts.some((x, i, a) => i > 0 && x <= a[i - 1]))
      throw new Error("Bin cuts must increase strictly.");
    if (v.unmappedColumn !== undefined) {
      if (v.columnId !== "")
        throw new Error("An unmapped node cannot have a source column ID.");
      continue;
    }
    if (v.columnId === "") {
      if (v.representation !== "categorical" || v.parameterMode !== "uniform")
        throw new Error(
          "Manual variables must have categorical states and a uniform CPT.",
        );
      continue;
    }
    if (p.dataset && Number(v.columnId.slice(1)) >= p.dataset.headers.length)
      throw new Error(
        "Source column does not exist in the dataset descriptor.",
      );
    if (!/^c\d+$/.test(v.columnId))
      throw new Error("Invalid source column ID.");
  }
  if (new Set(p.edges.map((e) => e.id)).size !== p.edges.length)
    throw new Error("Duplicate edge IDs.");
  const seen = new Set<string>();
  for (const e of p.edges) {
    const key = `${e.source}:${e.target}`;
    if (
      !ids.has(e.source) ||
      !ids.has(e.target) ||
      e.source === e.target ||
      seen.has(key)
    )
      throw new Error("Invalid, self or duplicate edge.");
    seen.add(key);
  }
  let total = 0;
  for (const c of p.cpts) total += c.values.length;
  if (total > LIMITS.totalCells)
    throw new ModelError(
      "RESOURCE_LIMIT",
      "Model exceeds 5,000,000 CPT cells.",
    );
  const cpts = new Set<string>();
  for (const c of p.cpts) {
    const v = p.variables.find((v) => v.id === c.variableId);
    if (
      !v ||
      (v.parameterMode === "uniform") !== (c.origin === "uniform") ||
      cpts.has(c.variableId) ||
      c.signature !== signature(p, c.variableId) ||
      JSON.stringify(c.parentIds) !==
        JSON.stringify(parents(p, c.variableId)) ||
      c.values.length !== cptSize(p, c.variableId) ||
      c.counts.length !== c.values.length ||
      c.rowCounts.length !== c.values.length / v.states.length
    )
      throw new Error("Invalid or outdated CPT shape/signature.");
    cpts.add(c.variableId);
    for (let i = 0; i < c.values.length; i += v.states.length) {
      const row = c.values.slice(i, i + v.states.length);
      if (
        c.origin === "uniform" &&
        row.some((x) => Math.abs(x - 1 / v.states.length) > 1e-12)
      )
        throw new Error("Uniform CPT rows must have equal probabilities.");
      if (
        row.some((x) => x < 0 || x > 1) ||
        Math.abs(row.reduce((a, b) => a + b, 0) - 1) > 1e-9
      )
        throw new Error("CPT probabilities must sum to 1.");
    }
  }
  if (p.study) {
    const study = migrateStudyConstraints(p.study);
    const graph = validateProject(study.snapshot);
    const shape = study.targetIds.map(
      (id) => graph.variables.find((v) => v.id === id)?.states.length,
    );
    const group = graph.queryGroups.find((g) => g.id === study.groupId);
    if (
      graph.id !== p.id ||
      (study.groupId
        ? !group ||
          JSON.stringify(group.targetIds) !== JSON.stringify(study.targetIds)
        : study.targetIds.length !== 0 ||
          Object.keys(graph.evidence).length !== 0) ||
      JSON.stringify(shape) !== JSON.stringify(study.shape) ||
      study.shape.reduce((a, b) => a * b, 1) !== study.posterior.length ||
      Math.abs(study.posterior.reduce((a, b) => a + b, 0) - 1) > 1e-9 ||
      Object.keys(study.nodes).length !== graph.variables.length ||
      graph.variables.some((v) => !Object.hasOwn(study.nodes, v.id))
    )
      throw new Error("Invalid study query snapshot or node settings.");
    if (
      new Set(study.constraints!.map((c) => c.id)).size !==
        study.constraints!.length ||
      study.constraints!.some(
        (c) =>
          c.kind !== "expression" && !Object.hasOwn(study.nodes, c.variableId),
      )
    )
      throw new Error("Invalid study constraint IDs or variables.");
  }
  validateEvidence(p.variables, p.evidence);
  for (const group of p.queryGroups) {
    const evidence = group.evidence ?? group.savedEvidence;
    if (evidence) validateEvidence(p.variables, evidence);
  }
  return p;
}
function validateEvidence(
  variables: Variable[],
  evidence: Project["evidence"],
) {
  for (const [id, e] of Object.entries(evidence)) {
    const v = variables.find((v) => v.id === id);
    if (!v) throw new Error("Unknown evidence variable.");
    if (typeof e === "number" && e >= v.states.length)
      throw new Error("Unknown evidence state.");
    if (
      typeof e === "object" &&
      e.kind === "states" &&
      (new Set(e.states).size !== e.states.length ||
        e.states.some((k) => k >= v.states.length))
    )
      throw new Error("Unknown or duplicate evidence states.");
    if (
      typeof e === "object" &&
      e.kind === "threshold" &&
      v.representation === "categorical"
    )
      throw new Error("Numeric evidence requires a numeric variable.");
  }
}
export function inferenceReady(p: Project) {
  if (p.variables.some((v) => v.unmappedColumn))
    throw new ModelError(
      "UNMAPPED_SOURCE",
      "Map missing source columns in Data before training or inference.",
    );
  if (!p.variables.length)
    throw new ModelError("INVALID_GRAPH", "Add variables first.");
  if (cyclicNodes(p).length)
    throw new ModelError(
      "INVALID_GRAPH",
      "Resolve the highlighted cycle before training or inference.",
    );
  if (
    p.cpts.length !== p.variables.length ||
    p.cpts.some((c) => c.signature !== signature(p, c.variableId))
  )
    throw new ModelError(
      "INVALID_CPT",
      "Train CPTs for the current model before inference.",
    );
}
export function invalidate(p: Project) {
  p.cpts = p.cpts.filter(
    (c) =>
      c.signature === signature(p, c.variableId) &&
      p.variables.some((v) => v.id === c.variableId),
  );
}

export function numericBounds(v: Variable): [number, number] {
  return [
    v.binning?.bounds?.min ?? -Infinity,
    v.binning?.bounds?.max ?? Infinity,
  ];
}
export function outsideBinBounds(v: Variable, value: number) {
  const [min, max] = numericBounds(v);
  return value < min || value > max;
}
export function binLabel(
  v: Variable,
  index: number,
  format: (x: number) => string,
) {
  const cuts = v.binning!.cuts;
  const [min, max] = numericBounds(v);
  const left = index
    ? `[${format(cuts[index - 1])}`
    : min === -Infinity
      ? "(−∞"
      : `[${format(min)}`;
  const right =
    index < cuts.length
      ? `${format(cuts[index])})`
      : max === Infinity
        ? "+∞)"
        : `${format(max)}]`;
  return `${left}, ${right}`;
}
export function stateLabel(v: Variable, index: number): string {
  if (v.representation !== "discretised") return v.stateLabels[index];
  return binLabel(v, index, (x) => x.toFixed(v.displayDecimals));
}
export function precisionWarning(v: Variable): boolean {
  if (!v.binning) return false;
  const labels = v.binning.cuts.map((x) => x.toFixed(v.displayDecimals));
  return new Set(labels).size < labels.length;
}

export function thresholdCut(
  e: Extract<EvidenceValue, { kind: "threshold" }>,
): number {
  const cut =
    e.operator === "gt" || e.operator === "lte" ? nextUp(e.value) : e.value;
  if (!Number.isFinite(cut))
    throw new Error("Threshold is outside the supported finite range.");
  return cut;
}
export function allowedStates(v: Variable, e: EvidenceValue): number[] {
  if (typeof e === "number") return [e];
  if (e.kind === "states") return [...e.states];
  if (v.representation === "categorical")
    throw new Error("Numeric evidence requires a numeric variable.");
  const test = (x: number) =>
    e.operator === "gte"
      ? x >= e.value
      : e.operator === "gt"
        ? x > e.value
        : e.operator === "lt"
          ? x < e.value
          : x <= e.value;
  if (v.representation === "finiteNumeric")
    return v.states
      .map((s, i) => (test(Number(s)) ? i : -1))
      .filter((i) => i >= 0);
  const [min, max] = numericBounds(v);
  if (outsideBinBounds(v, e.value))
    throw new ModelError(
      "INVALID_EVIDENCE",
      `Numeric evidence is outside the bin bounds for ${v.label}.`,
    );
  if (e.value === min && (e.operator === "gte" || e.operator === "lt"))
    return e.operator === "gte" ? v.states.map((_, i) => i) : [];
  if (e.value === max && (e.operator === "lte" || e.operator === "gt"))
    return e.operator === "lte" ? v.states.map((_, i) => i) : [];
  const cut = thresholdCut(e),
    index = v.binning!.cuts.indexOf(cut);
  if (index < 0)
    throw new ModelError(
      "THRESHOLD_SPLITS_BIN",
      `The threshold splits a bin in ${v.label}. Add the exact cut and retrain; thresholds are never rounded to a nearby bin.`,
    );
  const upper = e.operator === "gte" || e.operator === "gt";
  return v.states
    .map((_, i) => i)
    .filter((i) => (upper ? i > index : i <= index));
}
export function queryEvidenceReady(group?: QueryGroup) {
  if (Object.keys(group?.evidenceReview ?? {}).length)
    throw new ModelError(
      "INVALID_EVIDENCE",
      "Review changed evidence in Queries before running this query.",
    );
}
export function resolveEvidence(p: Project): Record<string, number | number[]> {
  return Object.fromEntries(
    Object.entries(p.evidence).map(([id, e]) => {
      const states = allowedStates(
        p.variables.find((v) => v.id === id)!,
        e,
      );
      return [id, states.length === 1 ? states[0] : states];
    }),
  );
}
export function fixedEvidence(p: Project, id: string): boolean {
  const e = p.evidence[id];
  if (e === undefined) return false;
  try {
    return (
      allowedStates(
        p.variables.find((v) => v.id === id)!,
        e,
      ).length === 1
    );
  } catch {
    return false;
  }
}
export function evidenceLabel(v: Variable, e: EvidenceValue): string {
  if (typeof e === "object" && e.kind === "threshold")
    return `${v.label} ${{ gte: "≥", gt: ">", lt: "<", lte: "≤" }[e.operator]} ${e.value}`;
  const states = typeof e === "number" ? [e] : e.states;
  return `${v.label} ∈ {${states.map((k) => stateLabel(v, k)).join(", ")}}`;
}
