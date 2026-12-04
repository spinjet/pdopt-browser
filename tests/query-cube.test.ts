import { expect, test } from "vitest";
import {
  cubeAxisOrder,
  cubeScene,
  defaultCubeRotation,
  type CubeFigure,
  type CubeNormal,
} from "../src/query-cube";

test("both cutaway directions keep the correct layers on asymmetric axes", () => {
  const shape = [2, 3, 4];
  const figure: CubeFigure = {
    kind: "cube",
    axes: cubeAxisOrder.map((index) => ({
      index,
      label: String(index),
      states: Array.from({ length: shape[index] }, (_, state) => String(state)),
    })) as CubeFigure["axes"],
    shape,
    probabilities: Array(24).fill(1 / 24),
    max: 1 / 24,
    minProbability: 1 / 24,
    normal: 0,
    sliceIndex: 1,
    mode: "cutaway",
    cutSide: "high",
    rotation: defaultCubeRotation,
    zoom: 1,
    transparency: 0,
  };
  for (const normal of [0, 1, 2] as CubeNormal[]) {
    const index = cubeAxisOrder[normal];
    for (const cutSide of ["low", "high"] as const) {
      const scene = cubeScene({ ...figure, normal, cutSide });
      expect(scene.faces.length).toBeGreaterThan(0);
      expect(
        scene.faces.every(({ states }) =>
          cutSide === "high" ? states[normal] <= 1 : states[normal] >= 1,
        ),
      ).toBe(true);
      expect(
        scene.faces.some(
          ({ states }) =>
            states[normal] === (cutSide === "high" ? 0 : shape[index] - 1),
        ),
      ).toBe(true);
    }
  }
  expect(cubeScene({ ...figure, minProbability: 1 / 23 }).faces).toHaveLength(
    0,
  );
});
