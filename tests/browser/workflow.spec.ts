import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { openDiscreteFixture, openExploration } from "./fixtures";
const base = process.env.TEST_PATH || "/";
async function inference(page: Page) {
  await openExploration(page, "States & training");
}
async function build(page: Page) {
  await openExploration(page, "Network");
}
async function example(page: Page) {
  await page.goto(base);
  await openDiscreteFixture(page);
  await expect(page.locator("#network-panel .network-node")).toHaveCount(3);
  await inference(page);
  await expect(page.getByText("8 rows retained · 0 excluded")).toBeVisible();
}
async function train(page: Page) {
  await page.getByRole("button", { name: "Train model", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Trained 3 CPTs" }),
  ).toBeVisible();
}
async function failureTarget(page: Page) {
  const targets = page.getByRole("group", {
    name: "Targets for active query",
    exact: true,
  });
  await targets.getByLabel("Load", { exact: true }).uncheck();
  await targets.getByLabel("Failure", { exact: true }).check();
}
test("CSV → build → training → query evidence → posterior → save/open → corrupt file", async ({
  page,
}) => {
  const errors: string[] = [],
    remote: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (
      new URL(r.url()).origin !==
      new URL(process.env.TEST_URL || "http://127.0.0.1:4173").origin
    )
      remote.push(r.url());
  });
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  await page.getByTestId("csv-file").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Load,Material,Failure\nLow,Steel,No\nLow,Steel,No\nLow,Aluminium,No\nLow,Aluminium,Yes\nHigh,Steel,No\nHigh,Steel,Yes\nHigh,Aluminium,Yes\nHigh,Aluminium,Yes\n",
    ),
  });
  await expect(
    page
      .getByRole("tabpanel", { name: "Data", exact: true })
      .getByText("8 rows · 3 columns", { exact: true }),
  ).toBeVisible();
  await build(page);
  for (const [i, name] of ["Load", "Material", "Failure"].entries()) {
    await page
      .getByRole("button", { name: `Add ${name}`, exact: true })
      .click();
    await expect(page.locator("#network-panel .network-node")).toHaveCount(
      i + 1,
    );
  }
  await page.getByText("Connections · keyboard controls").click();
  const c = page.locator(".connection-controls");
  await c
    .getByRole("combobox", { name: "From", exact: true })
    .selectOption({ label: "Load" });
  await c
    .getByRole("combobox", { name: "To", exact: true })
    .selectOption({ label: "Failure" });
  await c.getByRole("button", { name: "Connect", exact: true }).click();
  await c
    .getByRole("combobox", { name: "From", exact: true })
    .selectOption({ label: "Material" });
  await c.getByRole("button", { name: "Connect", exact: true }).click();
  await inference(page);
  await expect(page.getByText("8 rows retained · 0 excluded")).toBeVisible();
  await train(page);
  await openExploration(page, "Queries");
  await failureTarget(page);
  const evidence = page.getByRole("group", {
    name: "Query evidence",
    exact: true,
  });
  await evidence
    .getByRole("combobox", { name: "Load", exact: true })
    .selectOption({ label: "High" });
  await evidence
    .getByRole("combobox", { name: "Material", exact: true })
    .selectOption({ label: "Aluminium" });
  await page
    .getByRole("button", { name: "Run selected query", exact: true })
    .click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".marginal-table")).toContainText("75.000%");
  await page
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  const figure = page.getByRole("dialog", { name: "Export query figure" });
  await figure.getByLabel("Figure format").selectOption("png");
  await figure.getByLabel("Width (mm)").fill("100");
  await figure.getByLabel("Resolution").selectOption("600");
  await figure
    .getByRole("combobox", { name: "Caption", exact: true })
    .selectOption("none");
  const pngDownload = page.waitForEvent("download");
  await figure.getByRole("button", { name: "Download PNG" }).click();
  const png = await readFile((await (await pngDownload).path())!);
  expect(png.toString("ascii", 12, 16)).toBe("IHDR");
  expect(png.readUInt32BE(16)).toBe(Math.round((100 / 25.4) * 600));
  expect(png.toString("ascii", 37, 41)).toBe("pHYs");
  expect(png.readUInt32BE(41)).toBe(Math.round(600 / 0.0254));
  expect(png.readUInt32BE(45)).toBe(Math.round(600 / 0.0254));
  expect(png[49]).toBe(1);
  await figure.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", { name: "Network graph", exact: true })
    .click();
  await expect(page.locator(".probability-node")).toHaveCount(3);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = await download;
  await page.getByTestId("project-file").setInputFiles((await file.path())!);
  await expect(
    page.getByText("Source attached", { exact: true }),
  ).toBeVisible();
  await openExploration(page, "Queries");
  await page
    .getByRole("button", { name: "Run selected query", exact: true })
    .click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await page.getByTestId("project-file").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from("{broken"),
  });
  await expect(page.getByRole("alert")).toContainText("Could not open");
  expect(errors).toEqual([]);
  expect(remote).toEqual([]);
});
test("cyclic drafts survive embedded save/open and can be repaired in Build", async ({
  page,
}) => {
  page.on("dialog", (d) => d.accept());
  await example(page);
  await build(page);
  await page.getByText("Connections · keyboard controls").click();
  const c = page.locator(".connection-controls");
  await c
    .getByRole("combobox", { name: "From", exact: true })
    .selectOption({ label: "Failure" });
  await c
    .getByRole("combobox", { name: "To", exact: true })
    .selectOption({ label: "Load" });
  await c.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Cycle detected");
  await page.getByRole("tab", { name: "Data", exact: true }).click();
  await page.getByText("Data settings", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Include raw CSV in project download" })
    .check();
  const d = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  const file = await d;
  await page.getByTestId("project-file").setInputFiles((await file.path())!);
  await expect(page.getByRole("alert")).toContainText("Cycle detected");
  await inference(page);
  await expect(
    page.getByRole("button", { name: "Train model", exact: true }),
  ).toBeDisabled();
  await openExploration(page, "Queries");
  await expect(
    page.getByRole("button", { name: "Run selected query", exact: true }),
  ).toBeDisabled();
  await build(page);
  await page
    .getByRole("button", {
      name: "Remove connection Failure to Load",
      exact: true,
    })
    .click();
  await expect(page.locator(".cycle-warning")).toHaveCount(0);
  await inference(page);
  await expect(
    page.getByRole("button", { name: "Train model", exact: true }),
  ).toBeEnabled();
});
test("numeric cuts, precision-only edits, missing rows and exact-boundary evidence", async ({
  page,
}) => {
  await page.goto(base);
  await page.getByTestId("csv-file").setInputFiles({
    name: "numeric.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Temperature,Material,Failure\n0,Steel,No\n5,Aluminium,No\n10,Steel,Yes\n15,Aluminium,Yes\n,Steel,No\n",
    ),
  });
  await build(page);
  for (const [i, name] of ["Temperature", "Material", "Failure"].entries()) {
    await page
      .getByRole("button", { name: `Add ${name}`, exact: true })
      .click();
    await expect(page.locator("#network-panel .network-node")).toHaveCount(
      i + 1,
    );
  }
  await openExploration(page, "States & training");
  await page
    .getByRole("combobox", { name: "Selected variable", exact: true })
    .selectOption({ label: "Temperature" });
  await page
    .getByLabel("Representation", { exact: true })
    .selectOption("discretised");
  await page
    .getByRole("region", { name: "Variable settings" })
    .locator("summary")
    .filter({ hasText: /^Advanced variable settings$/ })
    .click();
  await page
    .getByRole("combobox", { name: "Binning method", exact: true })
    .selectOption("manual");
  await page
    .getByRole("textbox", { name: "Thresholds (comma-separated)", exact: true })
    .fill("10");
  await page.getByRole("button", { name: "Apply settings and refit" }).click();
  await expect(
    page.getByText("2 EFFECTIVE STATES", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("spinbutton", { name: "Decimal places", exact: true })
    .fill("3");
  await page
    .getByRole("spinbutton", { name: "Decimal places", exact: true })
    .press("Tab");
  await expect(page.locator(".states")).toContainText("[10.000, 15.000]");
  await openExploration(page, "Network");
  await page.getByText("Connections · keyboard controls").click();
  const c = page.locator(".connection-controls");
  await c
    .getByRole("combobox", { name: "From", exact: true })
    .selectOption({ label: "Temperature" });
  await c
    .getByRole("combobox", { name: "To", exact: true })
    .selectOption({ label: "Failure" });
  await c.getByRole("button", { name: "Connect", exact: true }).click();
  await inference(page);
  await expect(page.getByText("4 rows retained · 1 excluded")).toBeVisible();
  await train(page);
  await openExploration(page, "Queries");
  const t = page.getByRole("group", {
    name: "Targets for active query",
    exact: true,
  });
  await t.getByLabel("Temperature", { exact: true }).uncheck();
  await t.getByLabel("Failure", { exact: true }).check();
  await page
    .getByRole("spinbutton", {
      name: "Numeric evidence for Temperature",
      exact: true,
    })
    .fill("10");
  await page.getByRole("button", { name: "Map value" }).click();
  await expect(
    page
      .getByRole("group", { name: "Query evidence", exact: true })
      .getByRole("combobox", { name: "Temperature", exact: true }),
  ).toHaveValue("1");
  await page
    .getByRole("button", { name: "Run selected query", exact: true })
    .click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".marginal-table")).toContainText("75.000%");
});
