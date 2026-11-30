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

export interface CubeFigure {
  kind: "cube";
  axes: [CubeAxis, CubeAxis, CubeAxis];
  shape: number[];
  probabilities: number[];
  max: number;
  sliceIndex: number;
  sliceOnly: boolean;
  rotation: CubeRotation;
}

type Point3 = [number, number, number];

export function cubeScene(data: CubeFigure, centerX: number, centerY: number) {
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
      x: centerX + 230 * across,
      y: centerY - 230 * up,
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
  const z = strata(data.sliceIndex, data.axes[2].states.length);
  const plane: Point3[] = [
    [-0.5, -0.5, z],
    [0.5, -0.5, z],
    [0.5, 0.5, z],
    [-0.5, 0.5, z],
  ];
  const strides = data.shape.map((_, i) =>
    data.shape.slice(i + 1).reduce((product, size) => product * size, 1),
  );
  const points = [];
  for (const [index, probability] of data.probabilities.entries()) {
    if (probability <= 0) continue;
    const states = data.axes.map(
      ({ index: axis }) => Math.floor(index / strides[axis]) % data.shape[axis],
    );
    const inSlice = states[2] === data.sliceIndex;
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
    radius: Math.max(1.3, Math.min(7, 92 / Math.max(...data.shape))),
    points,
  };
}
