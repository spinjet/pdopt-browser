import { expect, test } from "vitest";
import { emptyProject, validateProject } from "../src/domain";
import {
  describeDataset,
  mapSourceVariables,
  suggestColumnMapping,
} from "../src/dataset-replacement";
import { refitQueryEvidence } from "../src/evidence-refit";
import {
  configureVariable,
  parseCsv,
  scanTrainingRows,
  train,
} from "../src/processing";

test("representations use finite numeric content and distinct mathematical integers", async () => {
  const csv = [
    "Small,Large,Fraction,Mixed,Text,Aliases",
    "1,1,1.25,1,Yes,1",
    "2,2,2,2,No,1.0",
    "3,3,3,no,Yes,2",
    "4,4,4,4,No,3",
    "NA,5,NA,5,Yes,4",
  ].join("\n");
  const dataset = await parseCsv(csv, "types.csv", ",", ["", "NA"]);
  expect(dataset.profiles.map((p) => p.suggestedRepresentation)).toEqual([
    "categorical",
    "discretised",
    "discretised",
    "categorical",
    "categorical",
    "categorical",
  ]);
});

test("replacement preserves states and distinguishes missing columns from manual nodes", async () => {
  const old = await parseCsv("Number,Class\n1,A\n2,B\n", "old.csv", ",", [""]);
  const project = emptyProject();
  project.dataset = describeDataset(old);
  const numeric = configureVariable(
    old,
    project,
    "c0",
    "discretised",
    "equalWidth",
    5,
    [],
  );
  const category = configureVariable(
    old,
    project,
    "c1",
    "categorical",
    "equalWidth",
    5,
    [],
  );
  const manual = {
    ...category,
    columnId: "",
    id: crypto.randomUUID(),
    parameterMode: "uniform" as const,
  };
  project.variables = [numeric, category, manual];
  expect(validateProject({ ...project, schemaVersion: 5 })).toEqual(project);
  const next = await parseCsv(
    "Renamed,Extra,Number\nA,z,1\nC,z,3\nC,z,2\n",
    "new.csv",
    ",",
    [""],
  );
  const suggested = suggestColumnMapping(project, next);
  expect(suggested).toEqual({ [numeric.id]: 2, [category.id]: null });
  const after = {
    ...project,
    dataset: describeDataset(next),
    variables: mapSourceVariables(project, next, suggested),
  };
  expect(validateProject(after).variables[1]).toMatchObject({
    id: category.id,
    columnId: "",
    unmappedColumn: "Class",
  });
  expect(after.variables[2]).toEqual(manual);
  expect(() => train(next, after, "dirichlet", 1)).toThrow(
    "Map missing source",
  );
  expect(() =>
    mapSourceVariables(after, next, { ...suggested, [category.id]: 2 }),
  ).toThrow("more than once");
  after.variables = mapSourceVariables(after, next, {
    ...suggested,
    [category.id]: 0,
  });
  expect(after.variables[0]).toEqual({ ...numeric, columnId: "c2" });
  expect(after.variables[1]).toEqual({ ...category, columnId: "c0" });
  expect(scanTrainingRows(next, after)).toMatchObject({
    retained: 1,
    dropped: 2,
    outOfRange: 1,
    incompatibleRows: 2,
    incompatible: [{ variableId: category.id, count: 2, examples: ["C"] }],
  });
  expect(() => train(next, after, "dirichlet", 1)).toThrow(
    "Review incompatible data",
  );
  expect(train(next, after, "dirichlet", 1, true)).toMatchObject({
    retained: 1,
    dropped: 2,
  });
});

test("refitting remaps saved evidence by state value and flags missing states", async () => {
  const old = await parseCsv("Class\nB\nC\n", "old.csv", ",", [""]);
  const next = await parseCsv("Class\nA\nB\n", "new.csv", ",", [""]);
  const project = emptyProject();
  const variable = configureVariable(
    old,
    project,
    "c0",
    "categorical",
    "equalWidth",
    5,
    [],
  );
  project.variables = [variable];
  project.queryGroups = [0, 1].map((i) => ({
    id: "q" + i,
    name: "Query " + i,
    targetIds: [variable.id],
    evidence: { [variable.id]: i },
  }));
  const changed = configureVariable(
    next,
    project,
    "c0",
    "categorical",
    "equalWidth",
    5,
    [],
  );
  refitQueryEvidence(project, variable, changed);
  expect(project.queryGroups[0].evidence).toEqual({ [variable.id]: 1 });
  expect(project.queryGroups[1]).toMatchObject({
    evidence: {},
    evidenceReview: { [variable.id]: "Class ∈ {C}" },
  });
});
