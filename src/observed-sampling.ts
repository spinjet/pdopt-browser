import {
  allowedStates,
  type Dataset,
  type Project,
  type StudyValue,
  type Variable,
} from "./domain";
import type { JointResult } from "./engine";
import { randomGenerator } from "./numbers";
import { encode } from "./processing";
import type { PlotAxis } from "./study-plot";

export function datasetAxes(
  project: Pick<Project, "variables" | "missingTokens">,
  dataset: Dataset,
) {
  const missing = new Set(["", ...project.missingTokens]);
  const variables = new Map(
    project.variables.filter((v) => v.columnId).map((v) => [v.columnId, v]),
  );
  return dataset.headers.map((label, index): PlotAxis => {
    const v = variables.get("c" + index);
    let categories = v?.representation === "categorical" ? v.states : undefined;
    if (
      !v &&
      dataset.rows.some(
        (row) =>
          !missing.has(row[index]) && !Number.isFinite(Number(row[index])),
      )
    ) {
      const unique = new Set<string>();
      for (const row of dataset.rows) {
        const value = row[index];
        if (value !== undefined && !missing.has(value)) unique.add(value);
        if (unique.size >= 100) break;
      }
      categories = [...unique];
    }
    return {
      id: v?.id ?? "column:" + label,
      label: v?.label ?? label,
      categories,
    };
  });
}

export function observedRows(
  project: Pick<Project, "missingTokens" | "variables">,
  dataset: Dataset,
  axes = datasetAxes(project, dataset),
  indices?: number[],
) {
  const missing = new Set(["", ...project.missingTokens]);
  const convert = (row: string[]) =>
    row.map((raw, i): StudyValue => {
      if (missing.has(raw)) return "";
      const numeric = Number(raw);
      return !axes[i].categories && Number.isFinite(numeric) ? numeric : raw;
    });
  return indices
    ? indices.map((index) => convert(dataset.rows[index]))
    : dataset.rows.map(convert);
}

export function observedPosterior(
  project: Project,
  dataset: Dataset,
  joint: JointResult,
) {
  if (project.dataset?.hash !== dataset.hash)
    throw new Error("Attach the dataset used to compute the query.");
  const variables = new Map(project.variables.map((v) => [v.id, v]));
  const targets = joint.targetIds.map((id) => variables.get(id)!);
  const evidence = Object.entries(project.evidence).map(([id, value]) => {
    const variable = variables.get(id)!;
    return { variable, value, states: new Set(allowedStates(variable, value)) };
  });
  const missing = new Set(["", ...project.missingTokens]);
  const read = (v: Variable, row: string[]) => row[Number(v.columnId.slice(1))];
  const cells = joint.posterior.map((): number[] => []);
  for (const [index, row] of dataset.rows.entries()) {
    try {
      if (
        !evidence.every(({ variable, value, states }) => {
          const raw = read(variable, row);
          if (
            raw === undefined ||
            missing.has(raw) ||
            !states.has(encode(variable, raw))
          )
            return false;
          if (typeof value !== "object" || value.kind !== "threshold")
            return true;
          const n = Number(raw);
          return value.operator === "lt"
            ? n < value.value
            : value.operator === "lte"
              ? n <= value.value
              : value.operator === "gt"
                ? n > value.value
                : n >= value.value;
        })
      )
        continue;
      const cell = targets.reduce((address, variable, axis) => {
        const raw = read(variable, row);
        if (raw === undefined || missing.has(raw))
          throw new Error("Missing value");
        return address * joint.shape[axis] + encode(variable, raw);
      }, 0);
      if (joint.posterior[cell] > 0) cells[cell].push(index);
    } catch {
      /* Rows outside the fitted bins cannot support a posterior cell. */
    }
  }
  const weighted = cells.flatMap((rows, index) =>
    rows.length ? [{ rows, probability: joint.posterior[index] }] : [],
  );
  const mass = weighted.reduce((sum, cell) => sum + cell.probability, 0);
  return {
    mass,
    draw(count: number, seed: number) {
      if (!Number.isInteger(count) || count < 1 || count > 5000)
        throw new Error("Choose 1–5,000 rows.");
      if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
        throw new Error("Choose a valid integer seed.");
      if (!mass)
        throw new Error("No observed rows support positive posterior mass.");
      const rng = randomGenerator(seed);
      return Array.from({ length: count }, () => {
        let u = rng() * mass;
        const cell =
          weighted.find(({ probability }) => (u -= probability) < 0) ??
          weighted.at(-1)!;
        return cell.rows[Math.floor(rng() * cell.rows.length)];
      });
    },
  };
}
