import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openDiscreteFixture, openExploration } from "./fixtures";
import type { Project } from "../../src/domain";

const base = process.env.TEST_PATH || "/";
test("replace, save and remap sources before explicitly reviewing incompatible rows", async ({
  page,
}) => {
  let original!: Project;
  await page.goto(base);
  await openDiscreteFixture(page, (project) => {
    const material = project.variables[1];
    project.queryGroups[0].evidence = {
      [material.id]: material.states.indexOf("Aluminium"),
    };
    original = project;
  });
  const dataTab = page.getByRole("tab", { name: "Data", exact: true });
  const train = page.getByRole("button", { name: "Train model", exact: true });
  await openExploration(page, "States & training");
  await train.click();
  await expect(page.getByText(/Trained 3 CPTs/)).toBeVisible();
  await openExploration(page, "Queries");
  await page
    .getByRole("button", { name: "Run selected query", exact: true })
    .click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await dataTab.click();

  const file = {
    name: "replacement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Failure,Renamed,Extra,Load\nNo,Steel,1,Low\nYes,Steel,2,High\nNo,Other,3,Low\n",
    ),
  };
  const replacement = page.getByTestId("replace-csv-file");
  const preview = page.getByRole("dialog", { name: "Review CSV replacement" });
  const apply = preview.getByRole("button", { name: "Apply replacement" });
  await replacement.setInputFiles(file);
  await expect(preview.getByText("New columns: Renamed, Extra")).toBeVisible();
  await expect(preview.getByText(/Unmapped nodes: Material/)).toBeVisible();
  await expect(preview.getByLabel("Source for Load")).toHaveValue("3");
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByText("discrete-fixture.csv", { exact: false }).first(),
  ).toBeVisible();
  await replacement.setInputFiles(file);
  await apply.click();
  await expect(page.getByText(/CSV replaced. Network retained/)).toBeVisible();
  await openExploration(page, "States & training");
  await expect(train).toBeDisabled();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const path = (await (await download).path())!;
  const saved: Project = JSON.parse(await readFile(path, "utf-8"));
  expect(saved.schemaVersion).toBe(6);
  expect(saved.edges).toEqual(original.edges);
  expect(saved.queryGroups[0]).toMatchObject(original.queryGroups[0]);
  expect(saved.cpts).toEqual([]);
  expect(saved.variables[1]).toMatchObject({
    id: original.variables[1].id,
    unmappedColumn: "Material",
    columnId: "",
  });
  expect(saved.savedResults ?? []).toHaveLength(0);
  await page.getByTestId("project-file").setInputFiles(path);
  await expect(
    page.getByText("Project and dataset opened.", { exact: true }),
  ).toBeVisible();

  await dataTab.click();
  await page
    .getByRole("button", { name: "Map source columns", exact: true })
    .click();
  await preview
    .getByLabel("Source for Material")
    .selectOption({ label: "Renamed" });
  await expect(apply).toBeDisabled();
  await preview.getByRole("button", { name: "Preview mappings" }).click();
  await expect(preview.getByText(/2 rows compatible/)).toBeVisible();
  await expect(
    preview.getByText(/Material · 1 incompatible observations · Other/),
  ).toBeVisible();
  await apply.click();
  await openExploration(page, "States & training");
  await expect(train).toBeDisabled();
  await page
    .getByRole("button", { name: "Exclude these rows for training" })
    .click();
  await train.click();
  await expect(
    page.getByText(/Trained 3 CPTs from 2 rows; 1 excluded/),
  ).toBeVisible();
  await page
    .getByLabel("Selected variable", { exact: true })
    .selectOption({ label: "Material" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Apply settings and refit" }).click();
  await expect(page.getByLabel("State display name for Other")).toBeVisible();
  await train.click();
  await expect(
    page.getByText(/Trained 3 CPTs from 3 rows; 0 excluded/),
  ).toBeVisible();
  await openExploration(page, "Queries");
  await expect(page.getByText(/Material ∈ \{Aluminium\}/)).toBeVisible();
  const run = page.getByRole("button", {
    name: "Run selected query",
    exact: true,
  });
  await expect(run).toBeDisabled();
  await page.getByRole("button", { name: "Remove previous condition" }).click();
  await expect(run).toBeEnabled();
});

test("states layout and the training dialog work on a narrow screen", async ({
  page,
}) => {
  await page.goto(base);
  await openDiscreteFixture(page);
  await openExploration(page, "States & training");
  await page
    .getByLabel("Selected variable", { exact: true })
    .selectOption({ label: "Load" });
  const states = page.getByRole("region", { name: "Effective states" });
  const settings = page.getByRole("region", { name: "Variable settings" });
  expect((await states.boundingBox())!.x).toBeLessThan(
    (await settings.boundingBox())!.x,
  );
  await expect(page.getByLabel("Parameter mode", { exact: true })).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await states.boundingBox())!.x).toBe(
    (await settings.boundingBox())!.x,
  );
  await page
    .getByRole("button", { name: "Advanced training settings" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Advanced training settings",
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
