import { expect, test } from "vitest";
import {
  independentDraws,
  moments,
  morrisDesign,
  quantileTransform,
  wilson,
} from "../src/uncertainty";

test("seeded propagation recovers the moments of a linear response", () => {
  const inputs = {
    x: { kind: "uniform", low: 0, high: 3 },
    z: { kind: "uniform", low: 0, high: 2 },
  } as const;
  const rows = independentDraws(inputs, 10000, 42);
  const result = moments(rows.map(({ x, z }) => 2 * Number(x) + Number(z)))!;
  expect(Math.abs(result.mean - 4)).toBeLessThan(0.05);
  expect(Math.abs(result.sd - Math.sqrt(10 / 3))).toBeLessThan(0.05);
  expect(independentDraws(inputs, 10, 42)).toEqual(rows.slice(0, 10));
  expect(moments([7, 7, 7])?.sd).toBe(0);
});

test("Morris changes one independent quantile at a time and recovers the linear effects", () => {
  const { rows, steps } = morrisDesign(
    {
      x: { kind: "uniform", low: 0, high: 3 },
      z: { kind: "uniform", low: 0, high: 2 },
      constant: { kind: "fixed", value: 1 },
    },
    12,
    42,
  );
  const response = (i: number) => 2 * Number(rows[i].x) + Number(rows[i].z);
  expect(rows).toHaveLength(36);
  for (const { from, to, id, delta } of steps) {
    expect(
      Object.keys(rows[from]).filter(
        (key) => rows[from][key] !== rows[to][key],
      ),
    ).toEqual([id]);
    expect((response(to) - response(from)) / delta).toBeCloseTo(
      id === "x" ? 6 : 2,
    );
  }
});

test("bounded distributions and Wilson intervals retain their expected limits", () => {
  const normal = quantileTransform({
    kind: "normal",
    low: -1,
    high: 1,
    mean: 0,
    sigma: 1,
  });
  expect(normal(0.5)).toBeCloseTo(0);
  expect(normal(0.01)).toBeGreaterThan(-1);
  expect(normal(0.99)).toBeLessThan(1);
  expect(
    quantileTransform({ kind: "triangular", low: 0, high: 4, mode: 2 })(0.5),
  ).toBe(2);
  expect(wilson(50, 100)).toMatchObject({ events: 50, total: 100, rate: 0.5 });
  expect(wilson(0, 100)?.low).toBeCloseTo(0);
  expect(wilson(0, 0)).toBeUndefined();
});
