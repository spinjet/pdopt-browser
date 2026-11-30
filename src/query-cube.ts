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

export interface CubeFigure {
  kind: "cube";
  axes: [CubeAxis, CubeAxis, CubeAxis];
  shape: number[];
  probabilities: number[];
  max: number;
  minProbability: number;
  normal: CubeNormal;
  sliceIndex: number;
  sliceOnly: boolean;
  rotation: CubeRotation;
  zoom: number;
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
  const strata = (index: number, count: number) => (index + 0.5) / count - 0.5;
  const position = strata(
    data.sliceIndex,
    data.axes[data.normal].states.length,
  );
  const plane = corners.filter((corner) => corner[data.normal] < 0);
  // The corner enumeration follows binary order. Swap the last two to walk
  // around the plane so the outline does not cross itself.
  [plane[2], plane[3]] = [plane[3], plane[2]];
  for (const corner of plane) corner[data.normal] = position;
  const points = [];
  for (const [index, probability] of data.probabilities.entries()) {
    if (probability <= 0 || probability < data.minProbability) continue;
    const states = cubeStateIndices(data, index);
    const inSlice = states[data.normal] === data.sliceIndex;
    if (data.sliceOnly && !inSlice) continue;
    const [x, y, z] = states.map((state, axis) =>
      strata(state, data.axes[axis].states.length),
    );
    points.push({ ...project([x, y, z]), states, inSlice, probability, index });
  }
  points.sort((a, b) => a.depth - b.depth);
  return {
    edges,
    plane: plane.map(project),
    origin: projected[0],
    axisEnds: [projected[4], projected[2], projected[1]],
    radius: Math.max(
      1.3,
      Math.min(10, (92 * data.zoom) / Math.max(...data.shape)),
    ),
    points,
  };
}
