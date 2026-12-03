import { expect, test } from "@playwright/test";
import { openExploration } from "./fixtures";

test("resamples observed designs, saves a named source and compares it with the CSV", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await page
    .getByRole("button", { name: "Load cantilever beam example" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Cantilever example ready",
  );
  await openExploration(page, "States & training");
  await page.getByRole("button", { name: "Train model" }).click();
  await expect(page.getByRole("status")).toContainText("Trained 8 CPTs");
  await openExploration(page, "Queries");
  await page.getByRole("tab", { name: "Design space" }).click();
  await page.getByRole("button", { name: "Run selected query" }).click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Sampling", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Within each posterior cell" })
    .selectOption("observed");
  const subset = page.getByRole("checkbox", {
    name: "Sample the supported subset",
  });
  if (await subset.isVisible()) await subset.check();
  await page.getByRole("spinbutton", { name: "Sample count" }).fill("20");
  await page.getByRole("button", { name: "Generate samples" }).click();
  await page
    .getByRole("textbox", { name: "Run name" })
    .fill("Observed designs");
  await page
    .getByRole("button", { name: "Save and explore in Visual Analytics" })
    .click();
  const analytics = page.getByRole("tabpanel", { name: "Visual Analytics" });
  await expect(analytics.getByRole("status")).toContainText(
    "20 of 20 selected",
  );
  await analytics
    .getByRole("combobox", { name: "Compare with" })
    .selectOption("input");
  await expect(analytics.getByRole("status")).toContainText(
    "512 of 512 selected",
  );
  await analytics.getByRole("button", { name: "Scatter", exact: true }).click();
  await expect(analytics.getByLabel("Source comparison chart")).toBeVisible();
  await analytics.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    analytics.getByRole("region", { name: "Analytics table" }),
  ).toContainText("draw-1-row-");
});

test("shortlists designs from a seeded pool in a query-free study", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await page
    .getByRole("button", { name: "Load cantilever beam example" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Cantilever example ready",
  );
  await page.getByRole("tab", { name: "Optimisation Study" }).click();
  await page.getByRole("button", { name: "New study" }).click();
  await page.getByRole("tab", { name: "Sampling", exact: true }).click();
  await page.getByRole("button", { name: "Choose next simulations" }).click();
  await page.getByRole("spinbutton", { name: "Simulation budget" }).fill("3");
  await page
    .getByRole("button", { name: "Generate simulation shortlist" })
    .click();
  await expect(page.getByText(/3 of 3 requested designs selected/)).toBeVisible(
    { timeout: 15000 },
  );
  await expect(
    page.getByText(/Nearest observed design distance/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save and explore in Visual Analytics" })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "Visual Analytics" }),
  ).toBeVisible();
});
