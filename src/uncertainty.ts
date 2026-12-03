import { z } from "zod";
import { studyValueSchema, type Study, type StudyValue } from "./domain";
import { randomGenerator } from "./numbers";
import { encode } from "./processing";

const numeric = z.number();
export const inputDistributionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed"), value: studyValueSchema }),
  z.object({ kind: z.literal("uniform"), low: numeric, high: numeric }),
  z.object({
    kind: z.literal("triangular"),
    low: numeric,
    high: numeric,
    mode: numeric,
  }),
  z.object({
    kind: z.literal("normal"),
    low: numeric,
    high: numeric,
    mean: numeric,
    sigma: numeric.positive(),
  }),
  z.object({
    kind: z.literal("categorical"),
    values: z.array(z.string()).min(1).max(100),
  }),
]);
export type InputDistribution = z.infer<typeof inputDistributionSchema>;

function normalCdf(x: number) {
  // Abramowitz and Stegun 26.2.17, maximum absolute error 7.5e-8.
  const y = Math.abs(x);
  const t = 1 / (1 + 0.2316419 * y);
  const tail =
    (Math.exp((-y * y) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x < 0 ? tail : 1 - tail;
}
export function quantileTransform(input: InputDistribution) {
  if (input.kind === "fixed") return () => input.value;
  if (input.kind === "categorical")
    return (u: number) =>
      input.values[
        Math.min(input.values.length - 1, Math.floor(u * input.values.length))
      ];
  const { low, high } = input;
  if (low >= high) throw new Error("Uncertain input requires lower < upper.");
  if (input.kind === "uniform") return (u: number) => low + u * (high - low);
  if (input.kind === "triangular") {
    const { mode } = input;
    if (mode < low || mode > high)
      throw new Error("Triangular mode must lie within the bounds.");
    return (u: number) =>
      u < (mode - low) / (high - low)
        ? low + Math.sqrt(u * (high - low) * (mode - low))
        : high - Math.sqrt((1 - u) * (high - low) * (high - mode));
  }
  const cdf = (x: number) => normalCdf((x - input.mean) / input.sigma);
  const bottom = cdf(low),
    top = cdf(high);
  if (top - bottom < 1e-12)
    throw new Error(
      "Normal distribution has negligible mass inside the bounds.",
    );
  return (u: number) => {
    const target = bottom + u * (top - bottom);
    let a = low,
      b = high;
    for (let i = 0; i < 40; i++) {
      const mid = (a + b) / 2;
      if (cdf(mid) < target) a = mid;
      else b = mid;
    }
    return (a + b) / 2;
  };
}

export function independentDraws(
  inputs: Record<string, InputDistribution>,
  count: number,
  seed: number,
) {
  const random = randomGenerator(seed);
  const axes = Object.entries(inputs).map(
    ([id, value]) => [id, quantileTransform(value)] as const,
  );
  return Array.from({ length: count }, () =>
    Object.fromEntries(axes.map(([id, value]) => [id, value(random())])),
  );
}

export function morrisDesign(
  inputs: Record<string, InputDistribution>,
  trajectories: number,
  seed: number,
) {
  const random = randomGenerator(seed);
  const varying = Object.entries(inputs).filter(
    ([, value]) => value.kind !== "fixed",
  );
  if (!varying.length || varying.some(([, v]) => v.kind === "categorical"))
    throw new Error(
      "Morris screening requires independent numerical inputs. Set categorical inputs to fixed values.",
    );
  const transforms = varying.map(([, value]) => quantileTransform(value));
  const fixed = Object.fromEntries(
    Object.entries(inputs).flatMap(([id, value]) =>
      value.kind === "fixed" ? [[id, value.value]] : [],
    ),
  );
  const rows: Record<string, StudyValue>[] = [];
  const steps: { id: string; from: number; to: number; delta: number }[] = [];
  const delta = 2 / 3;
  for (let trajectory = 0; trajectory < trajectories; trajectory++) {
    const signs = varying.map(() => (random() < 0.5 ? -1 : 1));
    const coordinates = signs.map(
      (sign) => (Math.floor(random() * 2) + (sign < 0 ? 2 : 0)) / 3,
    );
    const order = varying.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    function row() {
      return {
        ...fixed,
        ...Object.fromEntries(
          varying.map(([id], i) => [
            id,
            transforms[i](Math.max(0, Math.min(1, coordinates[i]))),
          ]),
        ),
      };
    }
    rows.push(row());
    for (const axis of order) {
      const from = rows.length - 1;
      coordinates[axis] += signs[axis] * delta;
      steps.push({
        id: varying[axis][0],
        from,
        to: rows.length,
        delta: signs[axis] * delta,
      });
      rows.push(row());
    }
  }
  return { rows, steps };
}

export function wilson(events: number, total: number) {
  if (!total) return undefined;
  const rate = events / total;
  const z = 1.95996398454;
  const d = 1 + (z * z) / total;
  const center = (rate + (z * z) / (2 * total)) / d;
  const radius =
    (z *
      Math.sqrt((rate * (1 - rate)) / total + (z * z) / (4 * total * total))) /
    d;
  return {
    events,
    total,
    rate,
    low: Math.max(0, center - radius),
    high: Math.min(1, center + radius),
  };
}
export function moments(values: number[]) {
  if (!values.length) return undefined;
  const average = values.reduce((sum, n) => sum + n, 0) / values.length;
  const sd = Math.sqrt(
    values.reduce((sum, n) => sum + (n - average) ** 2, 0) / values.length,
  );
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p: number) => {
    const index = (sorted.length - 1) * p;
    const lower = Math.floor(index);
    return (
      sorted[lower] * (1 - (index - lower)) +
      sorted[Math.ceil(index)] * (index - lower)
    );
  };
  return {
    n: values.length,
    mean: average,
    sd,
    p05: q(0.05),
    p50: q(0.5),
    p95: q(0.95),
  };
}
export function conditionedGroups(
  study: Study,
  input: string,
  rows: Record<string, StudyValue>[],
  response: (index: number) => StudyValue | undefined,
  status: (index: number) => string,
) {
  const variable = study.snapshot.variables.find(({ id }) => id === input);
  if (!variable) return [];
  const groups = new Map<number, number[]>();
  for (const [i, row] of rows.entries()) {
    try {
      const state = encode(variable, String(row[input]));
      const group = groups.get(state) ?? [];
      group.push(i);
      groups.set(state, group);
    } catch {
      /* Out-of-range values are counted separately in the propagation summary. */
    }
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([state, indices]) => {
      const evaluated = indices.filter((i) => status(i) !== "Unevaluable");
      return {
        state: variable.stateLabels[state],
        count: indices.length,
        violation: wilson(
          evaluated.filter((i) => status(i) === "Violated").length,
          evaluated.length,
        ),
        response: moments(
          indices
            .map(response)
            .filter((v): v is number => typeof v === "number"),
        ),
      };
    });
}
