import { expect, test } from "vitest";
import { marginalizeJoint } from "../src/query-marginal";

test("marginalization sums omitted states for prior and posterior in the requested axis order", () => {
  const joint = {
    targetIds: ["a", "b", "c"],
    shape: [2, 3, 2],
    prior: [1, 0, 2, 1, 0, 0, 0, 2, 1, 0, 0, 1].map((n) => n / 8),
    posterior: [0, 0, 0, 4, 0, 1, 0, 0, 0, 1, 2, 0].map((n) => n / 8),
  };
  expect(marginalizeJoint(joint, [1])).toEqual({
    targetIds: ["b"],
    shape: [3],
    prior: [3 / 8, 4 / 8, 1 / 8],
    posterior: [0, 5 / 8, 3 / 8],
  });
  expect(marginalizeJoint(joint, [2, 0])).toEqual({
    targetIds: ["c", "a"],
    shape: [2, 2],
    prior: [3 / 8, 1 / 8, 1 / 8, 3 / 8],
    posterior: [0, 2 / 8, 5 / 8, 1 / 8],
  });
});
