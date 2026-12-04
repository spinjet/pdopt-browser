export interface CubeAxis {
  index: number;
  label: string;
  states: string[];
}

export interface CubeRotation {
  yaw: number;
  pitch: number;
}

export const defaultCubeRotation: CubeRotation = { yaw: -35, pitch: 25 };
export const cubeAxisNames = ["X", "Y", "Z"] as const;
export const cubeAxisOrder = [1, 0, 2] as const;
export const cubeAxisColours = ["#176080", "#32745e", "#895a37"] as const;
export const cubePlotSize = 440;
export type CubeNormal = 0 | 1 | 2;
export type CubeMode = "solid" | "cutaway" | "slice";

export interface CubeFigure {
  kind: "cube";
  axes: [CubeAxis, CubeAxis, CubeAxis];
  shape: number[];
  probabilities: number[];
  max: number;
  minProbability: number;
  normal: CubeNormal;
  sliceIndex: number;
  mode: CubeMode;
  cutSide: "low" | "high";
  rotation: CubeRotation;
  zoom: number;
  transparency: number;
}

type Point3 = [number, number, number];

function cubeStateIndices(data: CubeFigure, index: number) {
  const states = new Array<number>(3);
  for (let i = 2; i >= 0; i--) {
    states[i] = index % data.shape[i];
    index = Math.floor(index / data.shape[i]);
  }
  return data.axes.map((axis) => states[axis.index]);
}

export function cubePointValues(data: CubeFigure, index: number) {
  const states = cubeStateIndices(data, index);
  return data.axes.map((axis, i) => ({
    label: axis.label,
    value: axis.states[states[i]],
  }));
}

export function cubeScene(data: CubeFigure) {
  const center = cubePlotSize / 2;
  const scale = 235 * data.zoom;
  const yaw = (data.rotation.yaw * Math.PI) / 180;
  const pitch = (data.rotation.pitch * Math.PI) / 180;
  const [cosYaw, sinYaw, cosPitch, sinPitch] = [
    Math.cos(yaw),
    Math.sin(yaw),
    Math.cos(pitch),
    Math.sin(pitch),
  ];
  function project([x, y, z]: Point3) {
    const across = x * cosYaw - z * sinYaw;
    const back = x * sinYaw + z * cosYaw;
    const up = y * cosPitch - back * sinPitch;
    return {
      x: center + scale * across,
      y: center - scale * up,
      depth: y * sinPitch + back * cosPitch,
    };
  }
  const corners: Point3[] = [-0.5, 0.5].flatMap((x) =>
    [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z): Point3 => [x, y, z])),
  );
  const projected = corners.map(project);
  const edges = projected.flatMap((start, i) =>
    [1, 2, 4]
      .filter((bit) => !(i & bit))
      .map((bit) => [start, projected[i ^ bit]]),
  );
  const counts = data.axes.map((axis) => axis.states.length);
  const strides = data.axes.map(({ index }) =>
    data.shape.slice(index + 1).reduce((product, count) => product * count, 1),
  );
  const visible = data.probabilities.map((probability, index) => {
    if (probability <= 0 || probability < data.minProbability) return false;
    const originalAxis = data.axes[data.normal].index;
    const state =
      Math.floor(index / strides[data.normal]) % data.shape[originalAxis];
    if (data.mode === "slice") return state === data.sliceIndex;
    if (data.mode === "cutaway")
      return data.cutSide === "high"
        ? state <= data.sliceIndex
        : state >= data.sliceIndex;
    return true;
  });
  const forward = [sinYaw * cosPitch, sinPitch, cosYaw * cosPitch];
  const faces = [];
  for (const [index, shown] of visible.entries()) {
    if (!shown) continue;
    const states = cubeStateIndices(data, index);
    for (const axis of [0, 1, 2]) {
      if (Math.abs(forward[axis]) < 1e-8) continue;
      const side = forward[axis] > 0 ? 1 : -1;
      const neighbor = states[axis] + side;
      if (
        data.transparency === 0 &&
        neighbor >= 0 &&
        neighbor < counts[axis] &&
        visible[index + side * strides[axis]]
      )
        continue;
      const sides = [0, 1, 2].filter((dimension) => dimension !== axis);
      const polygon = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([u, v]) => {
        const corner = states.map(
          (state, dimension) =>
            (state +
              (dimension === axis
                ? Number(side > 0)
                : dimension === sides[0]
                  ? u
                  : v)) /
              counts[dimension] -
            0.5,
        ) as Point3;
        return project(corner);
      });
      const depth = polygon.reduce((sum, vertex) => sum + vertex.depth, 0) / 4;
      faces.push({
        index,
        states,
        polygon,
        depth,
        probability: data.probabilities[index],
      });
    }
  }
  faces.sort((a, b) => a.depth - b.depth);
  return {
    edges,
    origin: projected[0],
    axisEnds: [projected[4], projected[2], projected[1]],
    faces,
  };
}
