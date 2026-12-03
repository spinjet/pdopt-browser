import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("propagates tip-load uncertainty and screens its effect using the same response model", async ({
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
  await page
    .getByRole("button", { name: "Uncertainty and sensitivity", exact: true })
    .click();
  const load = page.getByRole("group", { name: "Tip load (N)" });
  await load
    .getByRole("combobox", { name: "Distribution" })
    .selectOption("uniform");
  await load.getByRole("spinbutton", { name: "Lower" }).fill("80");
  await load.getByRole("spinbutton", { name: "Upper" }).fill("120");
  await page.getByRole("spinbutton", { name: "Draws" }).fill("48");
  await page.getByRole("button", { name: "Run uncertainty analysis" }).click();
  await expect(
    page.getByRole("heading", { name: "Propagation results" }),
  ).toBeVisible({ timeout: 15000 });
  const promise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download uncertainty run" }).click();
  const run = JSON.parse(
    await readFile((await (await promise).path())!, "utf8"),
  );
  expect(run.result.valid).toBe(48);
  expect(
    run.result.output.some(
      (item: { summary?: { sd: number } }) =>
        item.summary && item.summary.sd > 0,
    ),
  ).toBe(true);
  await page
    .getByRole("combobox", { name: "Analysis", exact: true })
    .selectOption("morris");
  await page.getByRole("button", { name: "Run uncertainty analysis" }).click();
  await expect(
    page.getByRole("heading", { name: "Sensitivity results" }),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    page.getByText(/Tip load .*Mean absolute effect/).first(),
  ).toBeVisible();
  const morrisDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download uncertainty run" }).click();
  const screening = JSON.parse(
    await readFile((await (await morrisDownload).path())!, "utf8"),
  );
  expect(screening.result.fittedRevision).toBe(run.result.fittedRevision);
  await page
    .getByRole("button", { name: "Save and explore in Visual Analytics" })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "Visual Analytics" }),
  ).toBeVisible();
});
