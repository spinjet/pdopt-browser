import { z } from "zod";
import type { Dataset, Project, Variable } from "./domain";

export const DEFAULT_BINS = 5;
export const columnMappingSchema = z.record(
  z.string(),
  z.number().int().nonnegative().nullable(),
);
export type ColumnMapping = z.infer<typeof columnMappingSchema>;

export const trainingCoverageSchema = z.object({
  retained: z.number(),
  dropped: z.number(),
  outOfRange: z.number(),
  incompatibleRows: z.number(),
  incompatible: z.array(
    z.object({
      variableId: z.string(),
      count: z.number(),
      examples: z.array(z.string()),
    }),
  ),
  counts: z.array(z.array(z.number())),
});
export type TrainingCoverage = z.infer<typeof trainingCoverageSchema>;

export function sourceName(project: Project, variable: Variable) {
  return (
    variable.unmappedColumn ??
    (variable.columnId
      ? (project.dataset?.headers[Number(variable.columnId.slice(1))] ??
        variable.columnId)
      : undefined)
  );
}

export function suggestColumnMapping(
  project: Project,
  dataset: Dataset,
): ColumnMapping {
  const used = new Set<number>();
  const ordered = [...project.variables].sort(
    (a, b) => Number(!!b.columnId) - Number(!!a.columnId),
  );
  return Object.fromEntries(
    ordered.flatMap<[string, number | null]>((variable) => {
      const header = sourceName(project, variable);
      if (header === undefined) return [];
      const index = dataset.headers.indexOf(header);
      if (index < 0 || used.has(index)) return [[variable.id, null]];
      used.add(index);
      return [[variable.id, index]];
    }),
  );
}

export function mapSourceVariables(
  project: Project,
  dataset: Dataset,
  mapping: ColumnMapping,
): Variable[] {
  const used = new Set<number>();
  return project.variables.map((variable) => {
    const header = sourceName(project, variable);
    if (header === undefined) return variable;
    const index = mapping[variable.id];
    if (index === null)
      return { ...variable, columnId: "", unmappedColumn: header };
    if (!Number.isInteger(index) || dataset.headers[index] === undefined)
      throw new Error(
        `Choose a source for ${variable.label} or leave it unmapped.`,
      );
    if (used.has(index))
      throw new Error(
        `Column “${dataset.headers[index]}” is mapped more than once.`,
      );
    used.add(index);
    const { unmappedColumn: _, ...mapped } = variable;
    return { ...mapped, columnId: `c${index}` };
  });
}

export function describeDataset(
  dataset: Dataset,
): NonNullable<Project["dataset"]> {
  return {
    name: dataset.name,
    hash: dataset.hash,
    rowCount: dataset.rows.length,
    headers: dataset.headers,
    delimiter: dataset.delimiter,
  };
}
