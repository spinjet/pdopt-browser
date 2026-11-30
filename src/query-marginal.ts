import type { JointResult } from "./engine";

export function marginalizeJoint(
  joint: JointResult,
  axes: readonly number[],
): JointResult {
  const shape = axes.map((axis) => joint.shape[axis]);
  const size = shape.reduce((product, states) => product * states, 1);
  const prior = new Array<number>(size).fill(0);
  const posterior = new Array<number>(size).fill(0);
  const strides = joint.shape.map((_, axis) =>
    joint.shape
      .slice(axis + 1)
      .reduce((product, states) => product * states, 1),
  );
  for (let i = 0; i < joint.posterior.length; i++) {
    const j = axes.reduce((index, axis, k) => {
      const state = Math.floor(i / strides[axis]) % shape[k];
      return index * shape[k] + state;
    }, 0);
    prior[j] += joint.prior[i];
    posterior[j] += joint.posterior[i];
  }
  return {
    targetIds: axes.map((axis) => joint.targetIds[axis]),
    shape,
    prior,
    posterior,
  };
}
