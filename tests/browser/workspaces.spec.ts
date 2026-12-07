import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { openDiscreteFixture, openExploration } from "./fixtures";

test("cantilever tutorial demonstrates bending failure and a mass-constrained design space", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await page
    .getByRole("button", { name: "Help/Tutorial", exact: true })
    .click();
  const tutorial = page.getByRole("complementary", {
    name: "Help",
    exact: true,
  });
  await expect(
    tutorial.getByRole("heading", { name: "Data", exact: true }),
  ).toBeVisible();
  async function expectViewportLayout() {
    const header = page.locator(".topbar");
    const footer = page.getByRole("contentinfo");
    await expect(header).toBeInViewport({ ratio: 1 });
    await expect(footer).toBeInViewport({ ratio: 1 });
    const bounds = (await tutorial.boundingBox())!;
    const footerBounds = (await footer.boundingBox())!;
    expect(bounds.y + bounds.height).toBeCloseTo(footerBounds.y, 0);
    expect(footerBounds.y + footerBounds.height).toBeCloseTo(
      page.viewportSize()!.height,
      0,
    );
  }
  await expectViewportLayout();
  await tutorial
    .getByLabel("Help content")
    .selectOption({ label: "Cantilever tutorial" });
  await expect(
    tutorial.getByRole("heading", { name: "Cantilever beam tutorial" }),
  ).toBeVisible();
  const diagram = tutorial.getByRole("img", { name: /Cantilever schematic/ });
  await expect(diagram).toBeVisible();
  await expect
    .poll(() => diagram.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(680);
  await expect(
    tutorial.getByRole("heading", { name: "Calculations", exact: true }),
  ).toBeVisible();
  await expect(
    tutorial.getByRole("row").filter({ hasText: "Aluminium" }),
  ).toContainText("35");
  await expect(
    tutorial.getByRole("heading", { name: "Find a feasible design space" }),
  ).toBeVisible();
  await expect(tutorial).toContainText(
    "The Bayesian Network represents the cause-effect connection between the variables",
  );
  await expect(tutorial).toContainText("512 Latin hypercube samples");
  const steps = tutorial.getByRole("region", { name: "Tutorial steps" });
  async function expectTutorialToFitWidth() {
    const { horizontalOverflow, verticalOverflow, horizontalScroll } =
      await steps.evaluate((el) => ({
        horizontalOverflow: el.scrollWidth - el.clientWidth,
        verticalOverflow: el.scrollHeight - el.clientHeight,
        horizontalScroll: getComputedStyle(el).overflowX,
      }));
    expect(horizontalOverflow).toBe(0);
    expect(verticalOverflow).toBeGreaterThan(0);
    expect(horizontalScroll).toBe("auto");
    const panelWidth = (await steps.boundingBox())!.width;
    expect((await diagram.boundingBox())!.width).toBeLessThan(panelWidth);
    expect(
      (await tutorial.getByRole("table").boundingBox())!.width,
    ).toBeLessThan(panelWidth);
  }
  await expectTutorialToFitWidth();
  const wideContentScroll = await steps.evaluate((el) => {
    const wideContent = document.createElement("div");
    wideContent.style.width = "800px";
    wideContent.textContent = "Wide tutorial content";
    el.querySelector("article")!.append(wideContent);
    el.scrollLeft = 100;
    const position = el.scrollLeft;
    wideContent.remove();
    el.scrollLeft = 0;
    return position;
  });
  expect(wideContentScroll).toBe(100);
  const lastStep = steps.getByRole("heading", { name: "Sample and optimise" });
  await lastStep.scrollIntoViewIfNeeded();
  await expect(lastStep).toBeInViewport();
  await expect(
    tutorial.getByRole("button", { name: "Close tutorial" }),
  ).toBeInViewport();
  expect(await steps.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await openExploration(page, "Queries");
  await expect(steps).toBeVisible();
  await tutorial
    .getByLabel("Help content")
    .selectOption({ label: "Help for this view" });
  await expect(
    tutorial.getByRole("heading", { name: "Queries" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Data", exact: true }).click();
  await expect(
    tutorial.getByRole("heading", { name: "Data", exact: true }),
  ).toBeVisible();
  await tutorial
    .getByLabel("Help content")
    .selectOption({ label: "Cantilever tutorial" });
  const widthControl = tutorial.getByRole("slider", { name: "Panel width" });
  const originalWidth = (await tutorial.boundingBox())!.width;
  await widthControl.press("ArrowRight");
  expect((await tutorial.boundingBox())!.width).toBeGreaterThan(originalWidth);
  await page.setViewportSize({ width: 320, height: 500 });
  await expect(widthControl).toBeHidden();
  await expectViewportLayout();
  await expect(
    page.getByRole("tabpanel", { name: "Data", exact: true }),
  ).toBeHidden();
  expect((await steps.boundingBox())!.height).toBeGreaterThan(100);
  await expectTutorialToFitWidth();
  await tutorial.getByRole("button", { name: "Close tutorial" }).click();
  await page
    .getByRole("button", { name: "Help/Tutorial", exact: true })
    .click();
  await expect(steps).toBeVisible();
  await expect(
    tutorial.getByRole("heading", { name: "Help", exact: true }),
  ).toBeInViewport();
  await lastStep.scrollIntoViewIfNeeded();
  await expect(lastStep).toBeInViewport();
  await expect(
    tutorial.getByRole("button", { name: "Close tutorial" }),
  ).toBeInViewport();
  expect(await steps.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await tutorial.getByRole("button", { name: "Close tutorial" }).click();
  await expect(tutorial).not.toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "About", exact: true }).click();
  const about = page.getByRole("dialog", { name: "About PDOPT", exact: true });
  await expect(
    about.getByRole("heading", { name: "Theory", exact: true }),
  ).toBeVisible();
  await about.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", { name: "Load cantilever beam example" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Cantilever example ready",
  );
  const rawData = page.getByRole("tabpanel", { name: "Data", exact: true });
  await expect(
    rawData.getByText("512 rows · 8 columns", { exact: true }),
  ).toBeVisible();
  await expect(
    rawData.getByRole("columnheader", { name: "Beam mass (kg)" }),
  ).toBeVisible();
  await openExploration(page, "States & training");
  await page.getByRole("button", { name: "Train model" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Trained 8 CPTs from 512 rows",
  );
  await openExploration(page, "Queries");
  const evidence = page.getByRole("group", { name: "Query evidence" });
  const heatmap = page.locator(".joint-heatmap");
  await page.getByRole("tab", { name: "Design space", exact: true }).click();
  const queryNotation = page.locator("#queries-panel .query-notation");
  const resultNotation = page.locator("#results-panel .query-notation");
  const conditional =
    "P ( Width (mm), Depth (mm), Material | Tip load (N) = [87.50, 125.00), Failure = Passes, Beam mass (kg) < 1 )";
  await expect(queryNotation).toHaveText(conditional);
  const mass = evidence.locator(".evidence-control").filter({
    has: page.getByRole("combobox", { name: "Beam mass (kg)", exact: true }),
  });
  await mass.locator("summary").click();
  const threshold = mass.getByRole("spinbutton", {
    name: "Threshold for Beam mass (kg)",
  });
  await expect(threshold).toHaveValue("1");
  await page.getByRole("button", { name: "Run selected query" }).click();
  await expect(resultNotation).toHaveText(conditional);
  await expect(resultNotation).toBeVisible();
  await page.getByRole("checkbox", { name: "Show values" }).check();
  const materialSlice = page
    .getByRole("region", { name: "Query results" })
    .getByRole("combobox", { name: "Material", exact: true });
  const design = (b: number, h: number) =>
    heatmap.locator(`[data-cell="${b}-${h}"]`);
  const probability = (b: number, h: number) =>
    expect.poll(async () =>
      parseFloat((await design(b, h).getAttribute("title")) ?? ""),
    );
  await expect(heatmap.getByRole("button")).toHaveCount(16);
  await materialSlice.selectOption({ label: "Aluminium" });
  await probability(0, 1).toBeGreaterThan(0);
  await probability(3, 3).toBe(0);
  await materialSlice.selectOption({ label: "Titanium" });
  await probability(0, 1).toBeGreaterThan(0);
  await materialSlice.selectOption({ label: "Steel" });
  await probability(1, 1).toBe(0);
  await page
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  const exportDialog = page.getByRole("dialog", {
    name: "Export query figure",
  });
  const sliceDownload = page.waitForEvent("download");
  await exportDialog.getByRole("button", { name: "Download SVG" }).click();
  const sliceSvg = await readFile(
    (await (await sliceDownload).path())!,
    "utf8",
  );
  expect(sliceSvg).toContain("Material = Steel");
  expect(sliceSvg).toContain("Beam mass (kg) &lt; 1");
  expect(sliceSvg).not.toContain(
    "Joint probability of the displayed combinations",
  );
  await exportDialog
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Heatmap palette" })
    .selectOption("Greens");
  await page.getByRole("spinbutton", { name: "Decimal places" }).fill("6");
  await page.getByRole("spinbutton", { name: "Decimal places" }).press("Tab");
  await page
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  await exportDialog
    .getByRole("combobox", { name: "Caption", exact: true })
    .selectOption("custom");
  await exportDialog
    .getByRole("textbox", { name: "Custom caption" })
    .fill("Steel geometry & mass");
  await exportDialog
    .getByRole("checkbox", { name: "Material = Steel" })
    .uncheck();
  const customDownload = page.waitForEvent("download");
  await exportDialog.getByRole("button", { name: "Download SVG" }).click();
  const customSvg = await readFile(
    (await (await customDownload).path())!,
    "utf8",
  );
  expect(customSvg).toContain("Steel geometry &amp; mass");
  expect(customSvg).not.toContain("Material = Steel");
  expect(customSvg).toContain('stop-color="#f7fcf5"');
  const colorbarOnRight = await page.evaluate((svg) => {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const colorbar = doc.querySelector("[data-colorbar]")!;
    return Array.from(doc.querySelectorAll("[data-cell]")).every(
      (cell) =>
        Number(cell.getAttribute("x")) + Number(cell.getAttribute("width")) <
        Number(colorbar.getAttribute("x")),
    );
  }, customSvg);
  expect(colorbarOnRight).toBe(true);
  await exportDialog
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Network graph", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Export network image", exact: true })
    .click();
  const networkExport = page.getByRole("dialog", {
    name: "Export network image",
  });
  const networkDownload = page.waitForEvent("download");
  await networkExport
    .getByRole("button", { name: "Download network image" })
    .click();
  const networkSvg = await readFile(
    (await (await networkDownload).path())!,
    "utf8",
  );
  const graph = await page.evaluate((svg) => {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const nodes = Array.from(doc.querySelectorAll("g.node"));
    const material = nodes.find(
      (node) => node.querySelector("text")?.textContent === "Material",
    );
    const materialId = material?.querySelector("title")?.textContent;
    const materialEdges = Array.from(doc.querySelectorAll("g.edge")).filter(
      (edge) =>
        edge.querySelector("title")?.textContent?.startsWith(materialId + ":"),
    );
    const startXs = materialEdges.map((edge) =>
      Number(
        edge
          .querySelector("path")
          ?.getAttribute("d")
          ?.match(/^M(-?[\d.]+),/)?.[1],
      ),
    );
    const failure = nodes.find(
      (node) => node.querySelector("text")?.textContent === "Failure",
    );
    const lines = Array.from(failure?.querySelectorAll("text") ?? []).map(
      (line) => ({
        text: line.textContent,
        y: Number(line.getAttribute("y")),
        weight: line.getAttribute("font-weight"),
      }),
    );
    return {
      startXs,
      lines,
      edgeCount: doc.querySelectorAll("g.edge polygon").length,
    };
  }, networkSvg);
  expect(graph.startXs).toHaveLength(3);
  expect(new Set(graph.startXs).size).toBe(3);
  expect(graph.edgeCount).toBe(12);
  const [name, evidenceLine] = graph.lines;
  expect(name).toMatchObject({ text: "Failure", weight: "bold" });
  expect(evidenceLine.text).toContain("{Passes}");
  expect(graph.lines).toHaveLength(2);
  expect(networkSvg).toContain('fill="#426b81"');
  const downloadGraph = async () => {
    const pending = page.waitForEvent("download");
    await networkExport
      .getByRole("button", { name: "Download network image" })
      .click();
    return await readFile((await (await pending).path())!, "utf8");
  };
  const gap = await networkExport.evaluate((dialog) => {
    const options = dialog
      .querySelector(".graph-export-options")!
      .getBoundingClientRect();
    const preview = dialog
      .querySelector(".network-image-preview")!
      .getBoundingClientRect();
    return preview.left - options.right;
  });
  expect(gap).toBeGreaterThanOrEqual(12);

  const tailSpacing = networkExport.getByRole("slider", {
    name: "Outgoing tail spacing",
  });
  await tailSpacing.press("Home");
  await expect(tailSpacing).toBeEnabled();
  await tailSpacing.press("ArrowRight");
  await expect(tailSpacing).toHaveValue("1");
  const headSpacing = networkExport.getByRole("slider", {
    name: "Incoming arrowhead spacing",
  });
  await expect(headSpacing).toBeEnabled();
  await headSpacing.press("Home");
  await expect(headSpacing).toHaveValue("0");
  const tight = await downloadGraph();
  const spread = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const material = Array.from(doc.querySelectorAll("g.node")).find(
      (node) => node.querySelector("text")?.textContent === "Material",
    );
    const title = material?.querySelector("title")?.textContent;
    const starts = Array.from(doc.querySelectorAll("g.edge"))
      .filter((edge) =>
        edge.querySelector("title")?.textContent?.startsWith(title + ":"),
      )
      .map((edge) =>
        Number(
          edge
            .querySelector("path")
            ?.getAttribute("d")
            ?.match(/^M(-?[\d.]+),/)?.[1],
        ),
      );
    const failure = Array.from(doc.querySelectorAll("g.node")).find(
      (node) => node.querySelector("text")?.textContent === "Failure",
    );
    const failureId = failure?.querySelector("title")?.textContent;
    const tips = Array.from(doc.querySelectorAll("g.edge"))
      .filter(
        (edge) =>
          edge
            .querySelector("title")
            ?.textContent?.split("->")[1]
            .split(":")[0] === failureId,
      )
      .map(
        (edge) =>
          edge.querySelector("polygon")?.getAttribute("points")?.split(" ")[1],
      );
    return {
      tail: Math.max(...starts) - Math.min(...starts),
      head: Math.hypot(
        ...(tips[0] ?? "")
          .split(",")
          .map((value, i) => Number(value) - Number(tips[1]?.split(",")[i])),
      ),
      incoming: tips.length,
    };
  }, tight);
  expect(spread.tail).toBeGreaterThan(0);
  expect(spread.tail).toBeLessThanOrEqual(3);
  expect(spread.incoming).toBe(2);
  expect(spread.head).toBeLessThan(0.5);

  await networkExport
    .getByRole("combobox", { name: "Edge routing" })
    .selectOption("straight");
  const hybrid = await downloadGraph();
  const paths = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const names = Object.fromEntries(
      Array.from(doc.querySelectorAll("g.node")).map((node) => [
        node.querySelector("title")?.textContent,
        node.querySelector("text")?.textContent,
      ]),
    );
    return Array.from(doc.querySelectorAll("g.edge")).map((edge) => {
      const [source, target] = edge
        .querySelector("title")!
        .textContent!.split("->")
        .map((port) => port.split(":")[0]);
      return {
        source: names[source],
        target: names[target],
        d: edge.querySelector("path")?.getAttribute("d"),
      };
    });
  }, hybrid);
  expect(paths.some(({ d }) => /^M[-\d.,]+L[-\d.,]+$/.test(d ?? ""))).toBe(
    true,
  );
  expect(
    paths.find(
      ({ source, target }) => source === "Material" && target === "Failure",
    )?.d,
  ).toContain("C");
  expect(paths).toHaveLength(12);
  await networkExport
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit query" }).click();
  await page.getByRole("button", { name: "Duplicate query" }).click();
  await mass.locator("summary").click();
  await threshold.fill("2");
  await mass.getByRole("button", { name: "Apply threshold" }).click();
  await openExploration(page, "Results");
  await page
    .getByRole("button", { name: "Query results", exact: true })
    .click();
  const resultQuery = page
    .locator("#results-panel")
    .getByRole("combobox", { name: "Query", exact: true });
  await expect(
    page.getByText("Run a query to see its results here."),
  ).toBeVisible();
  await resultQuery.selectOption({ label: "Design space" });
  await expect(resultNotation).toHaveText(conditional);
  await resultQuery.selectOption({ label: "Design space (copy)" });
  await openExploration(page, "Queries");
  await page.getByRole("button", { name: "Run selected query" }).click();
  await expect(
    page.getByText("Current results", { exact: true }),
  ).toBeVisible();
  await materialSlice.selectOption({ label: "Steel" });
  await probability(1, 1).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Edit query" }).click();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project", exact: true }).click();
  await page
    .getByTestId("project-file")
    .setInputFiles(await (await file).path());
  await expect(page.getByRole("status")).toContainText(
    "Project and dataset opened",
  );
  await openExploration(page, "Queries");
  await page.getByRole("tab", { name: "Design space", exact: true }).click();
  await expect(queryNotation).toHaveText(conditional);
  await page
    .getByRole("tab", { name: "Design space (copy)", exact: true })
    .click();
  await expect(queryNotation).toHaveText(conditional.replace("< 1", "< 2"));
  await page.getByRole("button", { name: "Run selected query" }).click();
  await expect(resultNotation).toHaveText(conditional.replace("< 1", "< 2"));
  await materialSlice.selectOption({ label: "Steel" });
  await probability(1, 1).toBeGreaterThan(0);
});

test("wide raw data scrolls to the last row and column while keeping headers visible", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  const headers = Array.from(
    { length: 30 },
    (_, index) => `Column ${index + 1}`,
  );
  const rows = Array.from({ length: 200 }, (_, i) =>
    headers.map((_, j) => `R${i + 1} C${j + 1}`).join(","),
  );
  await page.getByTestId("csv-file").setInputFiles({
    name: "wide.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([headers.join(","), ...rows].join("\n")),
  });
  const dialog = page.getByRole("tabpanel", { name: "Data", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("columnheader")).toHaveCount(headers.length);
  const table = dialog.getByRole("region", { name: "Preview rows" });
  await table.scrollIntoViewIfNeeded();
  expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  await table.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    el.scrollTop = el.scrollHeight;
  });
  await expect(
    dialog.getByRole("columnheader", { name: "Column 30", exact: true }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole("cell", { name: "R200 C30", exact: true }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole("cell", { name: "R1 C1", exact: true }),
  ).toHaveCount(0);
  await openExploration(page, "Network");
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Manage data", exact: true }).click();
  await expect(dialog).toBeVisible();
});

test("raw data beyond the first 100,000 rows is accessible by row range", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await page.getByTestId("csv-file").setInputFiles({
    name: "large.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Index,Value\n" + "1,a\n".repeat(100_000) + "100001,last sample\n",
    ),
  });
  const dialog = page.getByRole("tabpanel", { name: "Data", exact: true });
  const range = dialog.getByRole("combobox", { name: "Row range" });
  await range.selectOption("1");
  await expect(
    dialog.getByRole("cell", { name: "last sample" }),
  ).toBeInViewport();
  await range.selectOption("0");
  await expect(dialog.getByRole("cell", { name: "last sample" })).toHaveCount(
    0,
  );
});

test("a 10 by 10 result fits on a laptop and shares probabilities with the network", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(process.env.TEST_PATH || "/");
  await openExploration(page, "Network");
  await page.getByText("Add a manual node", { exact: true }).click();
  for (const label of ["Load", "Response"]) {
    await page.getByLabel("Variable name").fill(label);
    await page.getByRole("button", { name: "Add node", exact: true }).click();
    await page.getByRole("button", { name: "Edit states" }).click();
    await page
      .getByLabel("States (one per line)")
      .fill(Array.from({ length: 10 }, (_, i) => label + " " + i).join("\n"));
    await page.getByRole("button", { name: "Apply states" }).click();
    if (label === "Load") await openExploration(page, "Network");
  }
  await page.getByRole("button", { name: "Train model" }).click();
  await expect(page.getByRole("status")).toContainText("Trained 2 CPTs");
  const projectDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save project" }).click();
  await page
    .getByTestId("project-file")
    .setInputFiles((await (await projectDownload).path())!);
  await expect(page.getByRole("status")).toContainText(/opened/i);
  await openExploration(page, "Queries");
  await page
    .getByRole("group", { name: "Targets for active query" })
    .getByLabel("Response")
    .check();
  await page
    .getByRole("group", { name: "Query evidence" })
    .getByRole("combobox", { name: "Load", exact: true })
    .selectOption({ label: "Load 0" });
  await page.getByRole("button", { name: "Run selected query" }).click();

  const heatmap = page.locator(".joint-heatmap");
  await expect(heatmap.getByRole("button")).toHaveCount(100);
  await expect(heatmap).toBeInViewport({ ratio: 1 });
  const firstCell = heatmap.locator('[data-cell="0-0"]');
  const lastCell = heatmap.locator('[data-cell="9-9"]');
  const firstBounds = (await firstCell.boundingBox())!;
  const lastBounds = (await lastCell.boundingBox())!;
  expect(firstBounds.width).toBeCloseTo(firstBounds.height, 1);
  expect(firstBounds.x).toBeLessThan(lastBounds.x);
  expect(firstBounds.y).toBeGreaterThan(lastBounds.y);
  const scroll = page.locator(".heatmap-scroll");
  expect(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect(
    await scroll.evaluate((el) => el.scrollHeight <= el.clientHeight),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  const figure = page.getByRole("dialog", { name: "Export query figure" });
  await expect(
    figure.getByRole("img", { name: "Preview of the exported query figure" }),
  ).toBeVisible();
  const svgDownload = page.waitForEvent("download");
  await figure.getByRole("button", { name: "Download SVG" }).click();
  const svg = await readFile((await (await svgDownload).path())!, "utf8");
  expect(svg.match(/data-cell=/g)).toHaveLength(100);
  expect(svg).toContain('width="180mm"');
  expect(svg).toContain("Response 9");
  const squareExport = await page.evaluate((source) => {
    const document = new DOMParser().parseFromString(source, "image/svg+xml");
    const first = document.querySelector('[data-cell="0-0"]')!;
    const last = document.querySelector('[data-cell="9-9"]')!;
    return {
      square: Array.from(document.querySelectorAll("[data-cell]")).every(
        (cell) =>
          Number(cell.getAttribute("width")) ===
          Number(cell.getAttribute("height")),
      ),
      ascendingX:
        Number(first.getAttribute("x")) < Number(last.getAttribute("x")),
      ascendingY:
        Number(first.getAttribute("y")) > Number(last.getAttribute("y")),
    };
  }, svg);
  expect(squareExport).toEqual({
    square: true,
    ascendingX: true,
    ascendingY: true,
  });
  const preview = figure.getByRole("img", {
    name: "Preview of the exported query figure",
  });
  async function previewSvg() {
    return decodeURIComponent(
      (await preview.getAttribute("src"))!.split(",")[1],
    );
  }
  await figure.getByRole("checkbox", { name: "Compact layout" }).check();
  const compact = await previewSvg();
  const viewBox = (source: string) =>
    source
      .match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!
      .slice(1)
      .map(Number);
  expect(viewBox(compact)[0]).toBeLessThan(viewBox(svg)[0]);
  expect(viewBox(compact)[1]).toBeLessThan(viewBox(svg)[1]);
  await figure.getByRole("slider", { name: "Axis names size" }).press("End");
  await figure.getByRole("slider", { name: "Caption text size" }).press("Home");
  const typography = await previewSvg();
  expect(typography).toContain('data-axis-name="" font-size="23.4"');
  expect(typography).toContain('data-figure-caption="" font-size="7.8"');
  await figure
    .getByRole("spinbutton", { name: "Colorbar decimal places" })
    .fill("0");
  await figure
    .getByRole("spinbutton", { name: "Colorbar thickness" })
    .fill("20");
  const barHeight = (source: string) =>
    Number(source.match(/data-colorbar=""[^>]*height="([\d.]+)"/)![1]);
  const fullBar = await previewSvg();
  expect(fullBar).toMatch(/data-colorbar=""[^>]*width="20"/);
  expect(fullBar).toMatch(/data-colorbar-tick=""[^>]*><tspan[^>]*>0%/);
  const scale = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const bar = doc.querySelector("[data-colorbar]")!;
    const title = doc.querySelector("[data-colorbar-title]")!;
    const position = title.getAttribute("transform")!;
    const translated = position.match(
      /^translate\(([^,]+),([^)]+)\) rotate\(-90\)$/,
    );
    return {
      title: title.textContent,
      titleX: Number(translated?.[1]),
      titleY: Number(translated?.[2]),
      tickX: Number(
        doc.querySelector("[data-colorbar-tick]")!.getAttribute("x"),
      ),
      barCenter:
        Number(bar.getAttribute("y")) + Number(bar.getAttribute("height")) / 2,
    };
  }, fullBar);
  expect(scale.title).toBe("Joint probability");
  expect(scale.titleX).toBeGreaterThan(scale.tickX);
  expect(scale.titleY).toBeCloseTo(scale.barCenter);
  await figure.getByRole("slider", { name: "Colorbar length" }).press("Home");
  expect(barHeight(await previewSvg())).toBeCloseTo(barHeight(fullBar) / 4);
  await figure.getByRole("checkbox", { name: "Show colorbar" }).uncheck();
  const withoutBar = await previewSvg();
  expect(withoutBar).not.toContain("data-colorbar=");
  expect(viewBox(withoutBar)[0]).toBeLessThan(viewBox(fullBar)[0]);
  await figure.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  const narrowBounds = (await firstCell.boundingBox())!;
  expect(narrowBounds.width).toBeLessThan(firstBounds.width);
  expect(narrowBounds.width).toBeCloseTo(narrowBounds.height, 1);
  expect(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  await heatmap.locator('[data-cell="0-0"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(heatmap.locator('[data-cell="0-1"]')).toBeFocused();
  await expect(page.locator(".heatmap-detail")).toContainText("10.000%");
  await page.keyboard.press("ArrowUp");
  await expect(heatmap.locator('[data-cell="1-1"]')).toBeFocused();
  await page.getByLabel("Show values").check();
  await expect(heatmap.locator('[data-cell="9-9"]')).toHaveText("0.000%");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    page.locator(".combination-table tbody tr").first(),
  ).toContainText("10.000%");
  await page.getByRole("button", { name: "Network graph" }).click();
  await expect(heatmap).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Inference network" }),
  ).toBeVisible();
  const graph = page.locator("#results-panel .graph-wrap");
  const zoom = () =>
    graph
      .locator(".vue-flow__transformationpane")
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  await page.setViewportSize({ width: 600, height: 900 });
  await expect
    .poll(async () => (await graph.boundingBox())!.height)
    .toBeGreaterThan(300);
  const initialZoom = await zoom();
  const initialHeight = (await graph.boundingBox())!.height;
  await page.setViewportSize({ width: 1864, height: 1065 });
  await expect
    .poll(async () => (await graph.boundingBox())!.height)
    .toBeGreaterThan(initialHeight + 100);
  await expect.poll(zoom).toBeGreaterThan(initialZoom);
  await expect
    .poll(() =>
      page
        .locator("footer")
        .evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
    )
    .toBe(1065);
  const load = page
    .locator(".probability-node")
    .filter({ has: page.getByText("Load", { exact: true }) });
  await expect(load).toContainText("100.000%");
  await load.getByRole("button", { name: "All 10 states" }).click();
  await expect(load).toContainText("Load 9");
  await page
    .getByRole("button", { name: "Query results", exact: true })
    .click();
  await expect(page.locator(".combination-table")).toBeVisible();
  await page.getByRole("button", { name: "Edit query" }).click();
  await expect(
    page
      .getByRole("group", { name: "Query evidence" })
      .getByRole("combobox", { name: "Load", exact: true }),
  ).toHaveValue("0");
});

test("groups exploration views and remembers the selected view", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  const workspace = page.getByRole("tablist", {
    name: "Workspace",
    exact: true,
  });
  const exploration = workspace.getByRole("tab", {
    name: "Probabilistic Exploration",
    exact: true,
  });
  const study = workspace.getByRole("tab", {
    name: "Optimisation Study",
    exact: true,
  });
  const views = page.getByRole("tablist", { name: "Exploration views" });
  await expect(workspace.getByRole("tab")).toHaveText([
    "Data",
    "Probabilistic Exploration",
    "Sampling",
    "Visual Analytics",
    "Optimisation Study",
  ]);
  await expect(views).toBeHidden();
  await workspace
    .getByRole("tab", { name: "Data", exact: true })
    .press("ArrowRight");
  await expect(exploration).toBeFocused();
  await expect(views.getByRole("tab")).toHaveText([
    "Network",
    "States & training",
    "Queries",
    "Results",
  ]);
  const network = views.getByRole("tab", { name: "Network", exact: true });
  const results = views.getByRole("tab", { name: "Results", exact: true });
  await expect(network).toHaveAttribute("aria-selected", "true");
  await network.press("End");
  await expect(results).toBeFocused();
  await expect(
    page.getByRole("tabpanel", { name: "Results", exact: true }),
  ).toBeVisible();
  await study.click();
  await expect(
    page.getByRole("tabpanel", { name: "Optimisation Study", exact: true }),
  ).toBeVisible();
  await expect(views).toBeHidden();
  await exploration.click();
  await expect(results).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await exploration.click();
  await expect(network).toHaveAttribute("aria-selected", "true");
  const editor = page.getByRole("region", { name: "Network editor" });
  const footer = page.getByRole("contentinfo");
  for (const [width, height] of [
    [1280, 720],
    [1864, 1074],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => {
        const canvas = (await editor.boundingBox())!;
        const footerBounds = (await footer.boundingBox())!;
        return [
          canvas.y + canvas.height,
          footerBounds.y + footerBounds.height,
        ].map(Math.round);
      })
      .toEqual([
        height - Math.round((await footer.boundingBox())!.height),
        height,
      ]);
  }
  await page
    .getByRole("button", { name: "Help/Tutorial", exact: true })
    .click();
  const help = page.getByRole("complementary", { name: "Help", exact: true });
  await expect(
    help.getByRole("heading", { name: "Network", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () =>
      Math.round(
        (await footer.boundingBox())!.y + (await footer.boundingBox())!.height,
      ),
    )
    .toBe(1074);
  await openExploration(page, "States & training");
  await expect(
    help.getByRole("heading", { name: "States & training", exact: true }),
  ).toBeVisible();
  await openExploration(page, "Results");
  await expect(
    help.getByRole("heading", { name: "Results · Query results" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Network graph", exact: true })
    .click();
  await expect(
    help.getByRole("heading", { name: "Results · Network graph" }),
  ).toBeVisible();
  await study.click();
  await expect(
    help.getByRole("heading", { name: "Optimisation Study · Setup" }),
  ).toBeVisible();
  await help.getByRole("button", { name: "Close tutorial" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(study).toBeInViewport({ ratio: 1 });
});

test("inspects, rotates, zooms and exports a three-target cube with a linked slice", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await openDiscreteFixture(page, (project) => {
    project.queryGroups[0].targetIds = project.variables.map(({ id }) => id);
  });
  await openExploration(page, "States & training");
  await page.getByRole("button", { name: "Train model", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Trained 3 CPTs");
  await openExploration(page, "Queries");
  await page.getByRole("button", { name: "Run selected query" }).click();
  await page.getByRole("button", { name: "3D view" }).click();
  const cube = page.getByRole("region", { name: "Rotatable probability cube" });
  const cellIndices = () =>
    cube
      .locator("[data-cube-cell]")
      .evaluateAll((faces) =>
        [
          ...new Set(
            faces.map((face) => Number(face.getAttribute("data-cube-cell"))),
          ),
        ].sort(),
      );
  expect(await cellIndices()).toHaveLength(7);
  const display = page.getByRole("combobox", { name: "Cube display" });
  await expect(display).toHaveValue("solid");
  await display.selectOption("slice");
  const slice = page.getByRole("combobox", { name: "Slice value" });
  await slice.selectOption({ label: "No" });
  const point = cube.locator('[data-cube-cell="0"]').first();
  const sidebar = page.getByRole("complementary", { name: "3D view controls" });
  const opacity = sidebar.getByRole("slider", { name: "Cube transparency" });
  await expect(opacity).toHaveValue("0");
  await expect(cube.locator("[data-cube-axis-label]")).toHaveText([
    "Material",
    "Load",
    "Failure",
  ]);
  await display.selectOption("solid");
  await opacity.press("PageUp");
  await expect(opacity).toHaveValue("10");
  expect(await cellIndices()).toHaveLength(8);
  await expect(point).toHaveAttribute("opacity", "0.90");
  await opacity.press("Home");
  await display.selectOption("slice");
  await expect(
    page.getByRole("combobox", { name: "Rows", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Columns", exact: true }),
  ).toHaveCount(0);
  await expect(sidebar.getByRole("heading", { name: "Axes" })).toBeVisible();
  await expect(
    sidebar.getByRole("heading", { name: "Joint probability" }),
  ).toBeVisible();
  const cubeBounds = (await cube.boundingBox())!;
  expect((await sidebar.boundingBox())!.x).toBeGreaterThan(
    cubeBounds.x + cubeBounds.width,
  );
  await point.dispatchEvent("pointermove", {
    bubbles: true,
    pointerType: "mouse",
    clientX: 300,
    clientY: 300,
  });
  const tooltip = cube.getByRole("tooltip");
  await expect(tooltip).toContainText("X · Material");
  await expect(tooltip).toContainText("Aluminium");
  await expect(tooltip).toContainText("Y · Load");
  await expect(tooltip).toContainText("High");
  await expect(tooltip).toContainText("Z · Failure");
  await expect(tooltip).toContainText("No");
  await expect(tooltip).toContainText("6.250%");
  await display.selectOption("solid");
  const threshold = sidebar.getByRole("slider", {
    name: "Minimum joint probability",
  });
  for (let i = 0; i < 5; i++) await threshold.press("PageUp");
  await expect(threshold).toHaveAttribute("aria-valuetext", "9.375%");
  expect(await cellIndices()).toHaveLength(6);
  await threshold.press("End");
  await expect(threshold).toHaveAttribute("aria-valuetext", "18.750%");
  expect(await cellIndices()).toHaveLength(2);
  await expect(point).toHaveCount(0);
  await threshold.press("Home");
  expect(await cellIndices()).toHaveLength(7);
  await display.selectOption("slice");
  const initial = await point.getAttribute("points");
  await cube.dispatchEvent("wheel", { deltaY: -120 });
  await expect(sidebar.getByRole("slider", { name: "Zoom" })).not.toHaveValue(
    "1",
  );
  await expect(point).not.toHaveAttribute("points", initial!);
  await expect(tooltip).toBeHidden();
  await sidebar.getByRole("button", { name: "Reset view" }).click();
  await expect(point).toHaveAttribute("points", initial!);
  await cube.press("+");
  await expect(sidebar.getByRole("slider", { name: "Zoom" })).toHaveValue(
    "1.1",
  );
  const start = await point.getAttribute("points");
  await cube.press("ArrowRight");
  await expect(point).not.toHaveAttribute("points", start!);
  const beforeDrag = await point.getAttribute("points");
  await cube.scrollIntoViewIfNeeded();
  const bounds = (await cube.boundingBox())!;
  const y = Math.min(bounds.y + 120, page.viewportSize()!.height - 100);
  await page.mouse.move(bounds.x + 200, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 260, y + 20);
  await page.mouse.up();
  await expect(point).not.toHaveAttribute("points", beforeDrag!);
  const rotated = await point.getAttribute("points");

  const normal = sidebar.getByRole("combobox", { name: "Slice normal" });
  await normal.selectOption({ label: "X · Material" });
  await slice.selectOption({ label: "Steel" });
  expect(await cellIndices()).toEqual([2, 3, 6, 7]);
  await expect(point).toHaveCount(0);
  expect(await cellIndices()).toContain(2);
  await page.getByRole("button", { name: "Diagram", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Material", exact: true }),
  ).toHaveValue("1");
  await page.getByRole("button", { name: "3D view" }).click();
  await expect(normal).toHaveValue("0");
  await normal.selectOption({ label: "Y · Load" });
  await slice.selectOption({ label: "Low" });
  expect(await cellIndices()).toContain(4);
  await expect(cube.locator('[data-cube-cell="2"]')).toHaveCount(0);
  await normal.selectOption({ label: "Z · Failure" });
  await slice.selectOption({ label: "Yes" });
  expect(await cellIndices()).toEqual([1, 3, 5, 7]);
  await threshold.press("End");
  expect(await cellIndices()).toEqual([1]);
  await opacity.press("End");
  await expect(cube.locator("[data-cube-axis]")).toHaveCount(3);
  await expect(cube.locator("[data-cube-cell]").first()).toHaveAttribute(
    "opacity",
    "0.00",
  );
  await opacity.press("PageDown");
  const axes = cube.locator("[data-cube-axes]");
  await expect(axes).toHaveAttribute("pointer-events", "none");
  const geometry = await axes.evaluate((group) => {
    const distance = (line: Element) =>
      Math.hypot(
        Number(line.getAttribute("x2")) - Number(line.getAttribute("x1")),
        Number(line.getAttribute("y2")) - Number(line.getAttribute("y1")),
      );
    const edges = Array.from(group.parentElement!.children)
      .slice(0, 3)
      .reverse();
    return {
      beforeFaces: group.nextElementSibling?.hasAttribute("data-cube-cell"),
      extended: Array.from(
        group.querySelectorAll("[data-cube-axis]"),
        (line, index) => distance(line) > distance(edges[index]),
      ),
    };
  });
  expect(geometry).toEqual({ beforeFaces: true, extended: [true, true, true] });
  await expect(cube.locator("[data-cube-axis-label]")).toHaveText([
    "Material",
    "Load",
    "Failure",
  ]);
  const exportedX = await cube
    .locator('[data-cube-cell="1"]')
    .first()
    .getAttribute("points");
  await page
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  const figure = page.getByRole("dialog", { name: "Export query figure" });
  const download = page.waitForEvent("download");
  await figure.getByRole("button", { name: "Download SVG" }).click();
  const svg = await readFile((await (await download).path())!, "utf8");
  expect(svg).toContain("3D joint probability cube");
  expect(svg).toMatch(/data-cube-cell="1"[^>]*opacity="0.10"/);
  expect(svg.match(/data-cube-axis="/g)).toHaveLength(3);
  expect(svg).toContain("Failure = Yes");
  expect(svg).toContain(`data-cube-cell="1" points="${exportedX}"`);
  expect(new Set(svg.match(/data-cube-cell="\d+"/g))).toEqual(
    new Set(['data-cube-cell="1"']),
  );
  expect(svg).toContain("18.750%");
  const preview = figure.getByRole("img", {
    name: "Preview of the exported query figure",
  });
  const markup = async () =>
    decodeURIComponent((await preview.getAttribute("src"))!.split(",")[1]);
  await figure.getByRole("checkbox", { name: "Auto height" }).uncheck();
  await figure.getByRole("spinbutton", { name: "Width (mm)" }).fill("120");
  await figure.getByRole("spinbutton", { name: "Height (mm)" }).fill("90");
  await figure
    .getByRole("spinbutton", { name: "Colorbar decimal places" })
    .fill("1");
  await figure
    .getByRole("spinbutton", { name: "Colorbar thickness" })
    .fill("21");
  await figure.getByRole("slider", { name: "Colorbar length" }).press("Home");
  await figure
    .getByRole("slider", { name: "Colorbar title size" })
    .press("End");
  await figure
    .getByRole("slider", { name: "Colorbar tick text size" })
    .press("Home");
  await figure
    .getByRole("slider", { name: "Slice label text size" })
    .press("End");
  const adjusted = await markup();
  expect(adjusted).toContain('width="120mm" height="90.0000mm"');
  expect(adjusted).toMatch(/data-colorbar=""[^>]*height="21"/);
  expect(adjusted).toMatch(
    /data-colorbar-tick="" font-size="7.8"[^>]*><tspan[^>]*>18.8%/,
  );
  expect(adjusted).toContain('data-colorbar-title="" font-size="23.4"');
  expect(adjusted).toContain('data-slice-label="" font-size="23.4"');
  await figure.getByRole("checkbox", { name: "Show colorbar" }).uncheck();
  await figure.getByRole("checkbox", { name: "Show slice labels" }).uncheck();
  await figure
    .getByRole("combobox", { name: "Caption", exact: true })
    .selectOption("none");
  expect(await markup()).not.toMatch(
    /data-colorbar=|data-slice-label=|data-figure-caption=/,
  );
  await figure
    .getByRole("combobox", { name: "Figure format" })
    .selectOption("png");
  const pngDownload = page.waitForEvent("download");
  await figure.getByRole("button", { name: "Download PNG" }).click();
  const png = await readFile((await (await pngDownload).path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(1417);
  expect(png.readUInt32BE(20)).toBe(1063);
  await figure.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Diagram", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Failure", exact: true }),
  ).toHaveValue("1");
  await expect(page.locator(".joint-heatmap [data-cell]")).toHaveCount(4);
  await page.getByRole("button", { name: "3D view" }).click();
  await opacity.press("Home");
  await display.selectOption("solid");
  expect(await cellIndices()).toHaveLength(2);
  await threshold.press("Home");
  await display.selectOption("slice");
  await slice.selectOption({ label: "No" });
  await expect(point).toHaveAttribute("points", rotated!);
});

test("shows and exports 1D and 2D marginals under the original query evidence", async ({
  page,
}) => {
  await page.goto(process.env.TEST_PATH || "/");
  await openDiscreteFixture(page, (project) => {
    const [load, material, failure] = project.variables;
    const query = project.queryGroups[0];
    query.name = "Three targets";
    query.targetIds = [load.id, material.id, failure.id];
    query.evidence = { [failure.id]: failure.states.indexOf("Yes") };
    project.queryGroups.push({
      ...query,
      id: crypto.randomUUID(),
      name: "Two targets",
      targetIds: [load.id, material.id],
    });
  });
  await openExploration(page, "States & training");
  await page.getByRole("button", { name: "Train model", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Trained 3 CPTs");
  await openExploration(page, "Queries");
  await page
    .getByRole("button", { name: "Run all queries", exact: true })
    .click();
  const result = page.getByRole("region", {
    name: "Query results",
    exact: true,
  });
  const heatmap = result.locator(".joint-heatmap");
  const highAluminium = heatmap.locator('[data-cell="0-0"]');
  await expect(highAluminium).toHaveAttribute("title", "0.000%");
  await result.getByRole("button", { name: "2D marginal" }).click();
  await expect(result.getByText("Summed across Failure.")).toBeVisible();
  await expect(
    result.getByRole("combobox", { name: "Failure", exact: true }),
  ).toHaveCount(0);
  await expect(highAluminium).toHaveAttribute("title", "37.500%");
  await expect(result.getByLabel("Marginal probability scale")).toContainText(
    "37.500%",
  );

  async function exportSvg(distribution?: "prior" | "posterior") {
    await result
      .getByRole("button", { name: "Export figure", exact: true })
      .click();
    const figure = page.getByRole("dialog", { name: "Export query figure" });
    if (distribution) {
      const choice = figure.getByRole("combobox", { name: "Distribution" });
      await expect(choice).toHaveValue("posterior");
      await choice.selectOption(distribution);
    }
    const download = page.waitForEvent("download");
    await figure.getByRole("button", { name: "Download SVG" }).click();
    const svg = await readFile((await (await download).path())!, "utf8");
    await figure.getByRole("button", { name: "Close", exact: true }).click();
    return svg;
  }

  const pair = await exportSvg();
  expect(pair).toContain("P ( Load, Material | Failure = Yes )");
  expect(pair).toContain("Marginal probability heatmap");
  const axisLayout = await page.evaluate((source) => {
    const svg = new DOMParser().parseFromString(source, "image/svg+xml");
    const vertical = svg.querySelector('[data-axis-title="vertical"]')!;
    const horizontal = svg.querySelector('[data-axis-title="horizontal"]')!;
    const bottomLeft = svg.querySelector('[data-cell="0-0"]')!;
    const bottom =
      Number(bottomLeft.getAttribute("y")) +
      Number(bottomLeft.getAttribute("height"));
    return {
      vertical: vertical.textContent,
      rotation: vertical.getAttribute("transform"),
      horizontal: horizontal.textContent,
      below: Number(horizontal.getAttribute("y")) > bottom,
    };
  }, pair);
  expect(axisLayout).toEqual({
    vertical: "Load",
    rotation: expect.stringContaining("rotate(-90)"),
    horizontal: "Material",
    below: true,
  });

  await result.getByRole("button", { name: "1D marginal" }).click();
  await result
    .getByRole("combobox", { name: "Marginal variable" })
    .selectOption({ label: "Load" });
  const controls = result.getByRole("group", { name: "Figure controls" });
  const showPrior = controls.getByRole("checkbox", { name: "Show prior" });
  await expect(showPrior).not.toBeChecked();
  const histogram = result.getByRole("figure", {
    name: "Posterior probability histogram",
  });
  await expect(
    histogram.getByRole("img", { name: "High: 62.500%" }),
  ).toBeVisible();
  const height = (await histogram.boundingBox())!.height;
  const viewport = page.viewportSize()!;
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height + 180,
  });
  await expect
    .poll(async () => (await histogram.boundingBox())!.height)
    .toBeGreaterThan(height + 150);
  const bars = await histogram
    .locator(".histogram-bar")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const bounds = element.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, bottom: bounds.bottom };
      }),
    );
  expect(bars[0].x).toBeLessThan(bars[1].x);
  expect(bars[0].y).toBeLessThan(bars[1].y);
  expect(bars[0].bottom).toBeCloseTo(bars[1].bottom, 1);
  expect((await controls.boundingBox())!.y).toBeGreaterThan(bars[0].bottom);
  await page.setViewportSize(viewport);

  await showPrior.check();
  await expect(
    result
      .getByRole("figure", { name: "Prior probability histogram" })
      .getByRole("img", { name: "High: 50.000%" }),
  ).toBeVisible();
  const priorFromView = await exportSvg();
  expect(priorFromView).toContain("P ( Load )");
  expect(priorFromView).toContain("Prior probability by state");
  await showPrior.uncheck();

  const single = await exportSvg();
  expect(single).toContain("P ( Load | Failure = Yes )");
  expect(single).toContain("Posterior probability by state");
  expect(single).toMatch(/data-axis-title="vertical"[^>]*rotate\(-90\)/);
  expect(single).toMatch(/data-axis-title="horizontal"[^>]*><tspan[^>]*>Load/);
  expect(single.match(/data-histogram-bar=/g)).toHaveLength(2);
  const priorFromExport = await exportSvg("prior");
  expect(priorFromExport).toBe(priorFromView);
  await expect(showPrior).not.toBeChecked();

  await controls
    .getByRole("button", { name: "Export figure", exact: true })
    .click();
  const exportDialog = page.getByRole("dialog", {
    name: "Export query figure",
  });
  await exportDialog
    .getByRole("combobox", { name: "Distribution" })
    .selectOption("prior");
  await exportDialog
    .getByRole("combobox", { name: "Figure format" })
    .selectOption("png");
  const pngDownload = page.waitForEvent("download");
  await exportDialog.getByRole("button", { name: "Download PNG" }).click();
  expect(
    (await readFile((await (await pngDownload).path())!))
      .subarray(1, 4)
      .toString(),
  ).toBe("PNG");
  await exportDialog
    .getByRole("button", { name: "Close", exact: true })
    .click();

  await page
    .locator("#results-panel")
    .getByRole("combobox", { name: "Query", exact: true })
    .selectOption({ label: "Two targets" });
  await expect(result.getByRole("button", { name: "2D marginal" })).toHaveCount(
    0,
  );
  await result.getByRole("button", { name: "1D marginal" }).click();
  await expect(
    histogram.getByRole("img", { name: "High: 62.500%" }),
  ).toBeVisible();
});
