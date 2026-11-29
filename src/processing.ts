import { binLabel, outsideBinBounds, type BinBounds } from "./domain";
import Papa from "papaparse";
import {
  LIMITS,
  defaultStateLabels,
  cyclicNodes,
  cptSize,
  parents,
  signature,
  type Dataset,
  type Project,
  type Variable,
  type Cpt,
} from "./domain";
import { ModelError } from "./engine";
export async function parseCsv(
  csv: string,
  name: string,
  delimiter: string,
  tokens: string[],
): Promise<Dataset> {
  if (new TextEncoder().encode(csv).length > LIMITS.fileBytes)
    throw new ModelError("RESOURCE_LIMIT", "CSV exceeds 100 MiB.");
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), {
    delimiter,
    skipEmptyLines: "greedy",
  });
  if (parsed.errors.length)
    throw new ModelError(
      "DATA_PARSE_ERROR",
      parsed.errors.map((e) => e.message).join("; "),
    );
  const [headers, ...rows] = parsed.data;
  if (
    !headers?.length ||
    headers.some((h) => !h.trim()) ||
    new Set(headers).size !== headers.length
  )
    throw new ModelError(
      "DATA_PARSE_ERROR",
      "Headers must be nonblank and unique.",
    );
  if (!rows.length)
    throw new ModelError("EMPTY_DATASET", "CSV has no data rows.");
  if (headers.length > LIMITS.columns || rows.length > LIMITS.rows)
    throw new ModelError(
      "RESOURCE_LIMIT",
      "CSV exceeds 500 columns or 1,000,000 rows.",
    );
  if (rows.some((r) => r.length !== headers.length))
    throw new ModelError(
      "DATA_PARSE_ERROR",
      "Every row must have the same number of fields as the header.",
    );
  const missingTokens = new Set(tokens);
  const profiles = headers.map((_, i) => {
    const values = rows.map((r) => r[i]).filter((v) => !missingTokens.has(v));
    const unique = [...new Set(values)].sort();
    const numeric =
      unique.length > 0 &&
      unique.every((v) => v.trim() !== "" && Number.isFinite(Number(v)));
    return {
      missing: rows.length - values.length,
      unique: unique.length,
      numeric,
      suggestedRepresentation:
        numeric &&
        (unique.some((v) => !Number.isInteger(Number(v))) ||
          new Set(unique.map(Number)).size >= 5)
          ? ("discretised" as const)
          : ("categorical" as const),
      values: unique.slice(0, 65),
    };
  });
  const hash = [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(csv)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  return {
    csv,
    name,
    headers,
    rows,
    delimiter: parsed.meta.delimiter,
    hash,
    profiles,
  };
}
export function cutsFor(
  values: number[],
  method: "manual" | "equalWidth" | "quantile",
  bins: number,
  manual: number[] = [],
): number[] {
  if (!Number.isInteger(bins) || bins < 2 || bins > 64)
    throw new Error("Choose 2–64 bins.");
  if (!values.length || values.some((x) => !Number.isFinite(x)))
    throw new Error("No valid finite numeric data.");
  let cuts: number[];
  if (method === "manual") {
    cuts = manual;
    if (
      !cuts.length ||
      cuts.length > 63 ||
      cuts.some((x, i) => !Number.isFinite(x) || (i > 0 && x <= cuts[i - 1]))
    )
      throw new Error("Enter 1–63 strictly increasing finite thresholds.");
  } else {
    const sorted = [...values].sort((a, b) => a - b),
      min = sorted[0],
      max = sorted.at(-1)!;
    if (min === max)
      throw new Error(
        "Constant numeric columns cannot form multiple bins. Exclude this variable.",
      );
    cuts = Array.from({ length: bins - 1 }, (_, i) => {
      if (method === "equalWidth") return min + ((max - min) * (i + 1)) / bins;
      const at = ((sorted.length - 1) * (i + 1)) / bins,
        lo = Math.floor(at);
      return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
    });
    cuts = [...new Set(cuts)];
  }
  if (!cuts.length)
    throw new Error(
      "These cuts produce fewer than two effective states. Reduce bins or exclude the column.",
    );
  return cuts;
}
function binIndex(cuts: number[], value: number) {
  let index = 0;
  while (index < cuts.length && value >= cuts[index]) index++;
  return index;
}
export function encode(v: Variable, raw: string): number {
  if (v.representation === "discretised") {
    if (!raw.trim() || !Number.isFinite(Number(raw)))
      throw new Error(`Invalid numeric value in ${v.label}: ${raw}`);
    const n = Number(raw);
    if (outsideBinBounds(v, n))
      throw new Error(
        `Numeric value is outside the bin bounds for ${v.label}: ${raw}`,
      );
    return binIndex(v.binning!.cuts, n);
  }
  const value =
    v.representation === "finiteNumeric" ? String(Number(raw)) : raw;
  if (
    v.representation === "finiteNumeric" &&
    (!raw.trim() || !Number.isFinite(Number(raw)))
  )
    throw new Error(`Invalid numeric value in ${v.label}.`);
  const state = v.states.indexOf(value);
  if (state < 0) throw new Error(`Unknown state in ${v.label}: ${raw}`);
  return state;
}
export function configureVariable(
  dataset: Dataset,
  p: Project,
  columnId: string,
  representation: Variable["representation"],
  method: "manual" | "equalWidth" | "quantile",
  bins: number,
  manual: number[],
  bounds?: BinBounds,
): Variable {
  const index = Number(columnId.slice(1));
  if (!dataset.headers[index]) throw new Error("Source column not found.");
  const raw = dataset.rows
    .map((r) => r[index])
    .filter((v) => !p.missingTokens.includes(v));
  const existing = p.variables.find((v) => v.columnId === columnId);
  const v: Variable = {
    id: existing?.id || crypto.randomUUID(),
    label: existing?.label || dataset.headers[index],
    columnId,
    representation,
    states: [],
    stateLabels: [],
    displayDecimals: existing?.displayDecimals ?? 2,
    parameterMode: existing?.parameterMode ?? "learned",
    position: existing?.position || {
      x: 80 + (p.variables.length % 3) * 230,
      y: 80 + Math.floor(p.variables.length / 3) * 160,
    },
  };
  if (representation === "discretised") {
    if (raw.some((x) => !x.trim() || !Number.isFinite(Number(x))))
      throw new Error("Column contains invalid numeric values.");
    const values = raw.map(Number);
    let min = Infinity,
      max = -Infinity;
    for (const n of values) {
      min = Math.min(min, n);
      max = Math.max(max, n);
    }
    const choice =
      bounds ??
      existing?.binning?.bounds ??
      (existing?.binning
        ? { lower: "unbounded", upper: "unbounded" }
        : { lower: "observed", upper: "observed" });
    const lower =
      choice.lower === "observed"
        ? min
        : choice.lower === "zero"
          ? 0
          : choice.lower === "custom"
            ? choice.min
            : undefined;
    const upper =
      choice.upper === "observed"
        ? max
        : choice.upper === "custom"
          ? choice.max
          : undefined;
    if (
      (choice.lower !== "unbounded" && !Number.isFinite(lower)) ||
      (choice.upper !== "unbounded" && !Number.isFinite(upper)) ||
      (lower ?? -Infinity) >= (upper ?? Infinity)
    )
      throw new Error("Set a lower bin bound strictly below the upper bound.");
    const eligible = values.filter(
      (n) => n >= (lower ?? -Infinity) && n <= (upper ?? Infinity),
    );
    const fit =
      method === "equalWidth" &&
      eligible.length &&
      (lower !== undefined || upper !== undefined)
        ? [...eligible, lower ?? min, upper ?? max]
        : eligible;
    const cuts = cutsFor(fit, method, bins, manual);
    if (
      cuts.some(
        (c) =>
          !Number.isFinite(c) ||
          c <= (lower ?? -Infinity) ||
          c > (upper ?? Infinity),
      )
    )
      throw new Error(
        "Internal cuts must be above the lower bound and at or below the upper bound.",
      );
    v.binning = {
      method,
      cuts,
      requestedBins: method === "manual" ? cuts.length + 1 : bins,
      fittedRange: [min, max],
      algorithmVersion: "1",
      closure: "leftClosed",
      bounds: {
        lower: choice.lower,
        upper: choice.upper,
        min: lower,
        max: upper,
      },
    };
    v.states = Array.from({ length: cuts.length + 1 }, (_, i) =>
      binLabel(v, i, String),
    );
  } else {
    if (
      representation === "finiteNumeric" &&
      raw.some((x) => !x.trim() || !Number.isFinite(Number(x)))
    )
      throw new Error("Column contains invalid numeric values.");
    v.states = [
      ...new Set(
        raw.map((x) =>
          representation === "finiteNumeric" ? String(Number(x)) : x,
        ),
      ),
    ].sort(
      representation === "finiteNumeric"
        ? (a, b) => Number(a) - Number(b)
        : undefined,
    );
  }
  if (v.states.length < 2 || v.states.length > LIMITS.states)
    throw new Error(
      "Variables need 2–64 states. Discretise high-cardinality numeric columns; exclude constant columns.",
    );
  v.stateLabels = defaultStateLabels(
    v.states.map((state) => {
      const old = existing?.states.indexOf(state) ?? -1;
      return old >= 0 ? existing!.stateLabels[old] : state;
    }),
  );
  return v;
}
export function scanTrainingRows(
  dataset: Dataset,
  p: Project,
  collectEncoded = false,
) {
  const missing = new Set(p.missingTokens);
  const columns = p.variables.map((variable) => ({
    variable,
    index: variable.columnId ? Number(variable.columnId.slice(1)) : -1,
    states: new Map(variable.states.map((state, i) => [state, i])),
  }));
  const counts = p.variables.map((v) => v.states.map(() => 0));
  const incompatible = new Map<
    string,
    { variableId: string; count: number; examples: string[] }
  >();
  const encoded: number[][] = [];
  let retained = 0,
    outOfRange = 0,
    incompatibleRows = 0;
  for (const row of dataset.rows) {
    let incomplete = false,
      outside = false,
      unknown = false;
    const states = columns.map(({ variable: v, index, states }) => {
      if (index < 0) return -1;
      const raw = row[index];
      if (raw === undefined || missing.has(raw)) {
        incomplete = true;
        return -1;
      }
      const value =
        v.representation !== "categorical" && raw.trim() ? Number(raw) : NaN;
      const validNumber = Number.isFinite(value);
      if (v.representation === "discretised" && validNumber) {
        if (outsideBinBounds(v, value)) {
          outside = true;
          return -1;
        }
        return binIndex(v.binning!.cuts, value);
      }
      const state =
        v.representation === "categorical"
          ? states.get(raw)
          : v.representation === "finiteNumeric" && validNumber
            ? states.get(String(value))
            : undefined;
      if (state !== undefined) return state;
      unknown = true;
      let issue = incompatible.get(v.id);
      if (!issue) {
        issue = { variableId: v.id, count: 0, examples: [] };
        incompatible.set(v.id, issue);
      }
      issue.count++;
      const example = raw.length > 80 ? raw.slice(0, 80) + "…" : raw;
      if (issue.examples.length < 5 && !issue.examples.includes(example))
        issue.examples.push(example);
      return -1;
    });
    if (outside) outOfRange++;
    if (unknown) incompatibleRows++;
    if (incomplete || outside || unknown) continue;
    retained++;
    if (collectEncoded) encoded.push(states);
    states.forEach((state, i) => {
      if (state >= 0) counts[i][state]++;
    });
  }
  return {
    encoded,
    counts,
    retained,
    dropped: dataset.rows.length - retained,
    outOfRange,
    incompatibleRows,
    incompatible: [...incompatible.values()],
  };
}

export function prepareRows(
  dataset: Dataset,
  p: Project,
  excludeIncompatible = false,
) {
  if (p.variables.some((v) => v.unmappedColumn))
    throw new ModelError(
      "UNMAPPED_SOURCE",
      "Map missing source columns in Data before training.",
    );
  const result = scanTrainingRows(dataset, p, true);
  if (result.incompatibleRows && !excludeIncompatible)
    throw new ModelError(
      "REVIEW_REQUIRED",
      "Review incompatible data in States & training before training.",
    );
  if (!result.retained)
    throw new ModelError(
      "EMPTY_DATASET",
      "No complete records remain for the selected model variables.",
    );
  return result;
}
export function train(
  dataset: Dataset | undefined,
  p: Project,
  method: "mle" | "dirichlet",
  alpha: number,
  excludeIncompatible = false,
) {
  if (!p.variables.length) throw new Error("Add variables first.");
  if (p.variables.some((v) => v.unmappedColumn))
    throw new ModelError(
      "UNMAPPED_SOURCE",
      "Map missing source columns in Data before training.",
    );
  if (cyclicNodes(p).length)
    throw new ModelError(
      "INVALID_GRAPH",
      "Resolve the highlighted cycle before training.",
    );
  if (method === "dirichlet" && (!Number.isFinite(alpha) || alpha <= 0))
    throw new Error("Dirichlet α must be positive and finite.");
  const sizes = p.variables.map((v) => cptSize(p, v.id));
  if (sizes.reduce((a, b) => a + b, 0) > LIMITS.totalCells)
    throw new ModelError("RESOURCE_LIMIT", "Total CPT cells exceed 5,000,000.");
  if (!dataset && p.variables.some((v) => v.columnId))
    throw new Error("Reattach the matching CSV before training.");
  const prepared = dataset
      ? prepareRows(dataset, p, excludeIncompatible)
      : { encoded: [], retained: 0, dropped: 0 },
    a = method === "mle" ? 0 : alpha;
  const cpts: Cpt[] = p.variables.map((v, vi) => {
    const parentIds = parents(p, v.id),
      pi = parentIds.map((id) => p.variables.findIndex((x) => x.id === id)),
      r = v.states.length;
    const counts = Array(sizes[vi]).fill(0),
      rowCounts = Array(sizes[vi] / r).fill(0);
    const observable =
      !!v.columnId && pi.every((i) => !!p.variables[i].columnId);
    if (!observable && v.parameterMode === "learned")
      throw new Error(
        v.label +
          " has a manual parent. Use a CSV-backed parent or set this variable to a uniform CPT.",
      );
    for (const row of observable ? prepared.encoded : []) {
      let j = 0;
      pi.forEach((i) => {
        j = j * p.variables[i].states.length + row[i];
      });
      counts[j * r + row[vi]]++;
      rowCounts[j]++;
    }
    if (
      v.parameterMode !== "uniform" &&
      method === "mle" &&
      rowCounts.includes(0)
    )
      throw new ModelError(
        "UNOBSERVED_PARENT_CONFIGURATION",
        `${v.label} has unobserved parent combinations. Retrain with Dirichlet smoothing.`,
      );
    return {
      variableId: v.id,
      parentIds,
      counts,
      rowCounts,
      values: counts.map((n, i) =>
        v.parameterMode === "uniform"
          ? 1 / r
          : (n + a) / (rowCounts[Math.floor(i / r)] + r * a),
      ),
      signature: signature(p, v.id),
      origin: v.parameterMode === "uniform" ? "uniform" : method,
      alphaPerCell: v.parameterMode === "uniform" ? 0 : a,
      datasetHash: dataset?.hash ?? "",
      trainedAt: new Date().toISOString(),
    };
  });
  return { cpts, retained: prepared.retained, dropped: prepared.dropped };
}
