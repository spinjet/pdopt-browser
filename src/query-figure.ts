import { contrastText, rgbFromHex } from "./colors";
import {
  cubeAxisColours,
  cubeAxisNames,
  cubePlotSize,
  cubeScene,
  type CubeFigure,
} from "./query-cube";

interface ProbabilityState {
  label: string;
  prior: number;
  posterior: number;
}

export type HistogramDistribution = "prior" | "posterior";

export interface ProbabilityHistogramData {
  kind: "histogram";
  axis: string;
  states: ProbabilityState[];
  distribution: HistogramDistribution;
}

export function histogramScale(states: ProbabilityState[]) {
  const peak = Math.max(
    ...states.map((state) => Math.max(state.prior, state.posterior)),
  );
  if (!peak) return 1;
  const step = 10 ** Math.floor(Math.log10(peak)) / 4;
  return Math.min(1, Math.ceil(peak / step) * step);
}

export type QueryFigureData =
  | CubeFigure
  | ProbabilityHistogramData
  | {
      kind: "bars";
      axis: string;
      states: ProbabilityState[];
    }
  | {
      kind: "heatmap";
      rowAxis: string;
      columnAxis: string;
      rows: string[];
      columns: string[];
      probabilities: number[][];
      max: number;
      slice: { id: string; label: string }[];
      showValues: boolean;
      marginal?: boolean;
    };

// Selected stops from the Matplotlib colormaps, interpolated in sRGB.
export const figurePalettes = {
  Blues: ["#f7fbff", "#c6dbef", "#6baed6", "#2171b5", "#08306b"],
  Greens: ["#f7fcf5", "#c7e9c0", "#74c476", "#238b45", "#00441b"],
  Greys: ["#ffffff", "#d9d9d9", "#969696", "#525252", "#252525"],
  teal: ["#eff5f4", "#357f7e"],
  viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
  cividis: ["#00224e", "#434e6c", "#7d7c78", "#bcad6c", "#fee838"],
  plasma: ["#0d0887", "#7e03a8", "#cc4778", "#f89540", "#f0f921"],
  magma: ["#000004", "#51127c", "#b73779", "#fc8961", "#fcfdbf"],
  coolwarm: ["#3b4cc0", "#8db0fe", "#dddcdc", "#f4987a", "#b40426"],
  RdBu: [
    "#67001f",
    "#b2182b",
    "#d6604d",
    "#f4a582",
    "#fddbc7",
    "#f7f7f7",
    "#d1e5f0",
    "#92c5de",
    "#4393c3",
    "#2166ac",
    "#053061",
  ],
};
export type FigurePalette = keyof typeof figurePalettes;

function paletteColor(stops: number[][], t: number) {
  const position = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const left = Math.min(Math.floor(position), stops.length - 2);
  return stops[left].map((value, index) =>
    Math.round(value + (position - left) * (stops[left + 1][index] - value)),
  );
}

const font = "Arial, Helvetica, sans-serif";
const lineHeight = 16;

function escapeXml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function formatDecimal(value: number, digits = 3) {
  return value.toFixed(digits);
}

export function probabilityPercent(p: number, digits = 3) {
  return formatDecimal(p * 100, digits) + "%";
}

function heatmapRgb(p: number, max: number, palette: FigurePalette) {
  return paletteColor(
    figurePalettes[palette].map(rgbFromHex),
    max ? p / max : 0,
  );
}

export function heatmapColor(
  p: number,
  max: number,
  palette: FigurePalette = "Blues",
) {
  return `rgb(${heatmapRgb(p, max, palette).join(",")})`;
}

export function heatmapText(
  p: number,
  max: number,
  palette: FigurePalette = "Blues",
) {
  return contrastText(heatmapRgb(p, max, palette));
}

function wrapLabel(
  label: string,
  maxWidth: number,
  measure: (s: string) => number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of label.trim().split(/\s+/u)) {
    const joined = line ? line + " " + word : word;
    if (measure(joined) <= maxWidth) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (line && measure(line + character) > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  return [...lines, line];
}

function svgLabel(
  lines: string[],
  x: number,
  y: number,
  attributes = "",
  spacing = lineHeight,
) {
  return `<text x="${x}" y="${y}" ${attributes}>${lines
    .map(
      (line, i) =>
        `<tspan x="${x}" dy="${i ? spacing : 0}">${escapeXml(line)}</tspan>`,
    )
    .join("")}</text>`;
}

interface FigureOptions {
  caption: string;
  palette: FigurePalette;
  hiddenSlices: string[];
  digits?: number;
  compact?: boolean;
  axisScale?: number;
  captionScale?: number;
  heightMm?: number;
  showSlices?: boolean;
  showColorbar?: boolean;
  colorbarDigits?: number;
  colorbarThickness?: number;
  colorbarLength?: number;
  tickScale?: number;
  sliceScale?: number;
  colorbarTitleScale?: number;
  colorbarTickScale?: number;
}

function figureTypography(options: FigureOptions) {
  const fontSize = Math.round(1300 * (options.tickScale ?? 1)) / 100;
  const lineHeight = Math.ceil((fontSize * 16) / 13);
  const captionSize = Math.round(1300 * (options.captionScale ?? 1)) / 100;
  const captionHeight = Math.ceil((captionSize * 16) / 13);
  const padding = options.compact ? 6 : 20;
  const gap = options.compact ? 4 : 10;
  const context = document.createElement("canvas").getContext("2d");
  function measure(text: string, size: number, bold = false) {
    if (!context) return text.length * size * 0.62;
    context.font = `${bold ? "bold " : ""}${size}px ${font}`;
    return context.measureText(text).width;
  }
  function textStyle(scale = 1, kind: string, bold = false) {
    const size = Math.round(1300 * scale) / 100;
    const spacing = Math.ceil((size * 16) / 13);
    return {
      size,
      spacing,
      measure: (text: string) => measure(text, size, bold),
      label: (lines: string[], x: number, y: number, attributes = "") =>
        svgLabel(
          lines,
          x,
          y,
          `data-${kind}="" font-size="${size}" ${bold ? 'font-weight="bold"' : ""} ${attributes}`,
          spacing,
        ),
    };
  }
  return {
    axes: textStyle(options.axisScale, "axis-name", true),
    slices: textStyle(options.sliceScale, "slice-label"),
    colorbarTitle: textStyle(options.colorbarTitleScale, "colorbar-title"),
    colorbarTicks: textStyle(options.colorbarTickScale, "colorbar-tick"),
    fontSize,
    lineHeight,
    captionSize,
    captionHeight,
    padding,
    gap,
    measure: (text: string) => measure(text, fontSize),
    measureCaption: (text: string) => measure(text, captionSize),
    label: (lines: string[], x: number, y: number, attributes = "") =>
      svgLabel(lines, x, y, attributes, lineHeight),
    caption: (lines: string[], x: number, y: number) =>
      svgLabel(
        lines,
        x,
        y,
        `data-figure-caption="" font-size="${captionSize}"`,
        captionHeight,
      ),
  };
}

function finishFigure(
  content: string[],
  width: number,
  height: number,
  widthMm: number,
  options: FigureOptions,
  title: string,
  size: number,
) {
  const heightMm = options.heightMm ?? (widthMm * height) / width;
  const mmPerUnit = Math.min(widthMm / width, heightMm / height);
  const viewWidth = widthMm / mmPerUnit;
  const viewHeight = heightMm / mmPerUnit;
  const x = (width - viewWidth) / 2;
  const y = (height - viewHeight) / 2;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm.toFixed(4)}mm" viewBox="${options.heightMm ? x : 0} ${options.heightMm ? y : 0} ${options.heightMm ? viewWidth : width} ${options.heightMm ? viewHeight : height}" role="img" aria-label="${title}"><title>${title}</title><rect x="${x}" y="${y}" width="${viewWidth}" height="${viewHeight}" fill="white"/><g font-family="${font}" font-size="${size}" fill="#182b3b">${content.join("")}</g></svg>`,
    heightMm,
    textPoints: (size * mmPerUnit * 72) / 25.4,
  };
}

function layoutCubeAxes(
  data: CubeFigure,
  scene: ReturnType<typeof cubeScene>,
  fontSize: number,
) {
  const { origin } = scene;
  const spacing = Math.ceil(fontSize * 1.25);
  const measure = (text: string) => [...text].length * fontSize * 0.82;
  const boxes: { left: number; top: number; right: number; bottom: number }[] =
    [];
  const axes = scene.axisEnds.map((point, index) => {
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const length = Math.hypot(dx, dy);
    let extension = 1.36;
    if (length >= 1) {
      // A foreshortened axis can end inside the cube's silhouette. Extend
      // its projected ray past the last cube edge it crosses.
      for (const [a, b] of scene.edges) {
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const determinant = dx * ey - dy * ex;
        if (Math.abs(determinant) < 1e-6) continue;
        const ax = a.x - origin.x;
        const ay = a.y - origin.y;
        const onEdge = (ax * dy - ay * dx) / determinant;
        if (onEdge >= -1e-6 && onEdge <= 1 + 1e-6) {
          const alongAxis = (ax * ey - ay * ex) / determinant;
          extension = Math.max(extension, alongAxis + 22 / length);
        }
      }
    }
    const end = { x: origin.x + dx * extension, y: origin.y + dy * extension };
    const name = data.axes[index].label;
    const lines = wrapLabel(name, 145, measure);
    if (lines.length > 3)
      lines.splice(2, lines.length - 2, lines[2].slice(0, -1) + "…");
    const width = Math.max(...lines.map(measure));
    const height = lines.length * spacing;
    const left = dx >= 0 ? end.x + 7 : end.x - 7 - width;
    const preferred = end.y - height / 2;
    const candidates = [
      preferred,
      ...boxes.flatMap((box) => [box.top - height - 3, box.bottom + 3]),
    ].sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
    const top =
      candidates.find((y) =>
        boxes.every(
          (box) =>
            left + width < box.left ||
            left > box.right ||
            y + height <= box.top ||
            y >= box.bottom,
        ),
      ) ?? preferred;
    boxes.push({ left, top, right: left + width, bottom: top + height });
    return { end, name, lines, x: left, y: top + fontSize, spacing };
  });
  return { origin, axes, boxes };
}

export function renderCubePlot(
  data: CubeFigure,
  palette: FigurePalette,
  digits?: number,
  withTitles = false,
  axisFontSize = 13,
  compact = false,
) {
  const scene = cubeScene(data);
  const elements: string[] = [];
  const line = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    style: string,
  ) =>
    `<line x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" ${style}/>`;
  for (const [a, b] of scene.edges)
    elements.push(line(a, b, 'stroke="#94a9b7" stroke-width="1.25"'));
  const overlay = layoutCubeAxes(data, scene, axisFontSize);
  elements.push('<g data-cube-axes="" pointer-events="none">');
  for (const { end } of overlay.axes)
    elements.push(
      line(
        overlay.origin,
        end,
        'stroke="#fff" stroke-width="6" stroke-linecap="round"',
      ),
    );
  for (const [i, { end }] of overlay.axes.entries())
    elements.push(
      line(
        overlay.origin,
        end,
        `data-cube-axis="${i}" stroke="${cubeAxisColours[i]}" stroke-width="3.5" stroke-linecap="round"`,
      ),
    );
  elements.push("</g>");
  const opacity = (1 - data.transparency).toFixed(2);
  const stops = figurePalettes[palette].map(rgbFromHex);
  for (const face of scene.faces) {
    const title = withTitles
      ? data.axes
          .map((axis, i) => `${axis.label}: ${axis.states[face.states[i]]}`)
          .join(" · ")
      : "";
    const rgb = paletteColor(stops, data.max ? face.probability / data.max : 0);
    const polygon = face.polygon
      .map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`)
      .join(" ");
    elements.push(
      `<polygon data-cube-cell="${face.index}" points="${polygon}" fill="rgb(${rgb.join(",")})" stroke="#526b79" stroke-width="0.8" opacity="${opacity}"${data.transparency === 1 ? ' pointer-events="none"' : ""}>${withTitles ? `<title>${escapeXml(title)} · ${probabilityPercent(face.probability, digits)}</title>` : ""}</polygon>`,
    );
  }
  elements.push('<g data-cube-axis-labels="" pointer-events="none">');
  for (const [i, axis] of overlay.axes.entries()) {
    elements.push(
      `<g><title>${escapeXml(axis.name)}</title>${svgLabel(
        axis.lines,
        axis.x,
        axis.y,
        `data-cube-axis-label="${i}" fill="${cubeAxisColours[i]}" font-size="${axisFontSize}" font-weight="bold" stroke="white" stroke-width="3" stroke-linejoin="round" paint-order="stroke"`,
        axis.spacing,
      )}</g>`,
    );
  }
  elements.push("</g>");
  const corners = [
    ...(compact
      ? scene.edges.flat()
      : [
          { x: 4, y: 4 },
          { x: cubePlotSize - 4, y: cubePlotSize - 4 },
        ]),
    overlay.origin,
    ...overlay.axes.map(({ end }) => end),
    ...overlay.boxes.flatMap((box) => [
      { x: box.left, y: box.top },
      { x: box.right, y: box.bottom },
    ]),
  ];
  const left = Math.floor(Math.min(...corners.map(({ x }) => x))) - 4;
  const top = Math.floor(Math.min(...corners.map(({ y }) => y))) - 4;
  const width = Math.ceil(Math.max(...corners.map(({ x }) => x))) + 4 - left;
  const height = Math.ceil(Math.max(...corners.map(({ y }) => y))) + 4 - top;
  return {
    markup: elements.join(""),
    viewBox: [left, top, width, height].join(" "),
    width,
    height,
    hasCells: scene.faces.length > 0,
  };
}

function renderCubeFigure(
  data: CubeFigure,
  widthMm: number,
  options: FigureOptions,
) {
  const {
    axes,
    slices,
    colorbarTitle,
    colorbarTicks,
    fontSize,
    lineHeight,
    padding,
    gap,
    measure,
    captionSize,
    captionHeight,
    measureCaption,
    label,
    caption,
  } = figureTypography(options);
  const plot = renderCubePlot(
    data,
    options.palette,
    options.digits,
    true,
    axes.size,
    options.compact,
  );
  const { width: plotWidth, height: plotHeight } = plot;
  const sideWidth = Math.max(
    options.compact ? 155 : 220,
    fontSize * 10,
    options.showColorbar === false
      ? 0
      : colorbarTicks.measure(
          probabilityPercent(0, options.colorbarDigits ?? options.digits),
        ) +
          colorbarTicks.measure(
            probabilityPercent(
              data.max,
              options.colorbarDigits ?? options.digits,
            ),
          ) +
          gap,
  );
  const x = padding + plotWidth + (options.compact ? 10 : 20);
  const width = x + sideWidth + padding;
  const elements: string[] = [];
  let y = padding;
  if (options.caption) {
    const lines = wrapLabel(
      options.caption,
      width - 2 * padding,
      measureCaption,
    );
    elements.push(caption(lines, padding, y + captionSize));
    y += lines.length * captionHeight + gap;
  }
  function heading(
    value: string,
    x: number,
    maxWidth: number,
    attributes = "",
  ) {
    const lines = wrapLabel(value, maxWidth - 3, measure);
    elements.push(label(lines, x, y + fontSize, attributes));
    y += lines.length * lineHeight + gap;
  }
  const plotTop = y;
  elements.push(
    `<svg x="${padding}" y="${plotTop}" width="${plotWidth}" height="${plotHeight}" viewBox="${plot.viewBox}" overflow="hidden">${plot.markup}</svg>`,
  );
  const normal = data.axes[data.normal];
  if (options.showSlices !== false && data.mode !== "solid") {
    const sliceName =
      data.mode === "slice" ? "Selected slice" : "Cutaway from " + data.cutSide;
    const lines = wrapLabel(
      sliceName + " · " + normal.label + " = " + normal.states[data.sliceIndex],
      sideWidth,
      slices.measure,
    );
    elements.push(slices.label(lines, x, y + slices.size));
    y += lines.length * slices.spacing + gap;
  }
  for (const [i, axis] of data.axes.entries()) {
    const lines = wrapLabel(
      cubeAxisNames[i] + " · " + axis.label,
      sideWidth,
      axes.measure,
    );
    elements.push(
      axes.label(lines, x, y + axes.size, `fill="${cubeAxisColours[i]}"`),
    );
    y += lines.length * axes.spacing + gap;
    heading(`${axis.states[0]} → ${axis.states.at(-1)}`, x, sideWidth);
  }
  if (data.minProbability > 0)
    heading(
      `Minimum joint probability · ${probabilityPercent(data.minProbability, options.digits)}`,
      x,
      sideWidth,
    );
  if (options.showColorbar !== false) {
    const title = wrapLabel(
      "Joint probability",
      sideWidth,
      colorbarTitle.measure,
    );
    elements.push(colorbarTitle.label(title, x, y + colorbarTitle.size));
    y += title.length * colorbarTitle.spacing + gap;
    const colours = figurePalettes[options.palette];
    const percent = (p: number) =>
      probabilityPercent(p, options.colorbarDigits ?? options.digits);
    const gradient = colours
      .map(
        (colour, i) =>
          `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`,
      )
      .join("");
    const tickRoom =
      colorbarTicks.measure(percent(0)) +
      colorbarTicks.measure(percent(data.max)) +
      gap;
    const scaleWidth = Math.max(
      tickRoom,
      sideWidth * (options.colorbarLength ?? 1),
    );
    const thickness = options.colorbarThickness ?? 9;
    elements.push(
      `<defs><linearGradient id="cube-probability-scale">${gradient}</linearGradient></defs><rect data-colorbar="" x="${x}" y="${y}" width="${scaleWidth}" height="${thickness}" fill="${data.max ? "url(#cube-probability-scale)" : colours[0]}"/>`,
    );
    y += thickness + 3 + colorbarTicks.size;
    elements.push(colorbarTicks.label([percent(0)], x, y));
    elements.push(
      colorbarTicks.label(
        [percent(data.max)],
        x + scaleWidth,
        y,
        'text-anchor="end"',
      ),
    );
    y += Math.ceil(colorbarTicks.size / 3);
  }
  return finishFigure(
    elements,
    width,
    Math.max(plotTop + plotHeight, y) + padding,
    widthMm,
    options,
    "3D joint probability cube",
    fontSize,
  );
}

function renderHistogramFigure(
  data: ProbabilityHistogramData,
  widthMm: number,
  options: FigureOptions,
) {
  const {
    axes,
    fontSize,
    lineHeight,
    padding,
    gap,
    measure,
    measureCaption,
    captionSize,
    captionHeight,
    label,
    caption,
  } = figureTypography(options);
  const percent = (value: number) => probabilityPercent(value, options.digits);
  const max = histogramScale(data.states);
  const tickWidth = measure(percent(max));
  const left = Math.ceil(padding + axes.spacing + tickWidth + 12);
  const plotWidth = Math.max(
    options.compact ? 300 : 340,
    Math.max(45, 4 * fontSize) * data.states.length,
  );
  const width = left + plotWidth + padding;
  const band = plotWidth / data.states.length;
  const probabilityTitle =
    data.distribution === "prior"
      ? "Prior probability"
      : "Posterior probability";
  const content: string[] = [];
  let top = padding + fontSize * 0.75;
  if (options.caption) {
    const lines = wrapLabel(
      options.caption,
      width - 2 * padding,
      measureCaption,
    );
    content.push(caption(lines, padding, padding + captionSize));
    top += lines.length * captionHeight + gap;
  }
  const plotHeight = Math.max(
    options.compact ? 210 : 245,
    axes.measure(probabilityTitle) * 1.1,
  );
  const bottom = top + plotHeight;
  const stroke = "#ccd8df";
  for (let i = 0; i <= 4; i++) {
    const y = bottom - (plotHeight * i) / 4;
    content.push(
      `<path d="M${left - 4} ${y}H${left + plotWidth}" fill="none" stroke="${stroke}"/>`,
    );
    content.push(
      label(
        [percent((max * i) / 4)],
        left - 8,
        y + fontSize / 3,
        'text-anchor="end"',
      ),
    );
  }
  content.push(
    `<path d="M${left} ${top}V${bottom}" fill="none" stroke="${stroke}"/>`,
  );
  const colors = figurePalettes[options.palette];
  const fill =
    options.palette === "teal"
      ? data.distribution === "prior"
        ? "#677e97"
        : "#146a69"
      : colors.at(-1)!;
  const states = data.states.map(({ label }) =>
    wrapLabel(label, band - 6, measure),
  );
  for (const [i, state] of data.states.entries()) {
    const p = state[data.distribution];
    const center = left + (i + 0.5) * band;
    const barWidth = band * 0.82;
    const height = (p / max) * plotHeight;
    content.push(
      `<rect data-histogram-bar="${i}" x="${center - barWidth / 2}" y="${bottom - height}" width="${barWidth}" height="${height}" fill="${fill}"><title>${escapeXml(state.label)} · ${percent(p)}</title></rect>`,
    );
    content.push(
      label(states[i], center, bottom + lineHeight, 'text-anchor="middle"'),
    );
  }
  const axisY =
    bottom +
    Math.max(...states.map((lines) => lines.length)) * lineHeight +
    axes.size +
    gap;
  const horizontal = wrapLabel(data.axis, plotWidth, axes.measure);
  content.push(
    axes.label(
      horizontal,
      left + plotWidth / 2,
      axisY,
      'data-axis-title="horizontal" text-anchor="middle"',
    ),
  );
  content.push(
    `<g data-axis-title="vertical" transform="translate(${padding + axes.size},${(top + bottom) / 2}) rotate(-90)">${axes.label([probabilityTitle], 0, 0, 'text-anchor="middle"')}</g>`,
  );
  const height =
    axisY + (horizontal.length - 1) * axes.spacing + axes.size * 0.25 + padding;
  return finishFigure(
    content,
    width,
    height,
    widthMm,
    options,
    probabilityTitle + " by state",
    fontSize,
  );
}

export function renderQueryFigure(
  data: QueryFigureData,
  widthMm: number,
  options: FigureOptions,
) {
  if (data.kind === "cube") return renderCubeFigure(data, widthMm, options);
  if (data.kind === "histogram")
    return renderHistogramFigure(data, widthMm, options);
  const percent = (p: number) => probabilityPercent(p, options.digits);
  const {
    axes,
    slices,
    colorbarTitle,
    colorbarTicks,
    fontSize,
    lineHeight,
    padding,
    gap,
    measure,
    measureCaption,
    captionSize,
    captionHeight,
    label,
    caption,
  } = figureTypography(options);
  const compact = options.compact;
  const labels =
    data.kind === "bars" ? data.states.map((state) => state.label) : data.rows;
  const rowLabelWidth = Math.max(
    compact ? 0 : 68,
    Math.min(180, Math.ceil(Math.max(...labels.map(measure)))),
  );
  const rows = labels.map((s) => wrapLabel(s, rowLabelWidth, measure));
  const cellWidth =
    data.kind === "heatmap" && data.showValues
      ? Math.max(compact ? 32 : 67, measure(percent(data.max)) + 8)
      : compact
        ? 34
        : 46;
  const columns =
    data.kind === "heatmap"
      ? data.columns.map((s) => wrapLabel(s, 120, measure))
      : [];
  const rotate = columns.some(
    (lines) => lines.length > 1 || measure(lines[0]) > cellWidth - 6,
  );
  const colSpace = rotate
    ? Math.max(
        cellWidth,
        ...columns.map((lines) => lines.length * lineHeight + 8),
      )
    : cellWidth;
  const squareSize = Math.ceil(
    Math.max(
      colSpace,
      (2.5 *
        Math.max(
          fontSize,
          options.showColorbar === false ? 0 : colorbarTicks.size,
        )) /
        rows.length,
      ...rows.map((lines) => lines.length * lineHeight + 8),
    ),
  );
  const plotWidth = data.kind === "bars" ? 340 : columns.length * squareSize;
  const plotHeight =
    data.kind === "heatmap"
      ? rows.length * squareSize
      : rows.reduce(
          (height, lines) =>
            height + Math.max(30, lines.length * lineHeight + 8),
          0,
        );
  const verticalTitle = wrapLabel(
    data.kind === "heatmap" ? data.rowAxis : data.axis,
    Math.max(26, plotHeight - 4),
    axes.measure,
  );
  const x =
    padding + verticalTitle.length * axes.spacing + rowLabelWidth + gap + 4;
  const scaleTitle =
    data.kind === "heatmap" && data.marginal
      ? "Marginal probability"
      : "Joint probability";
  const showColorbar =
    data.kind === "heatmap" && options.showColorbar !== false;
  const scaleX = x + plotWidth + (showColorbar ? gap + 5 : 0);
  const thickness = options.colorbarThickness ?? 12;
  const scalePercent = (p: number) =>
    probabilityPercent(p, options.colorbarDigits ?? options.digits);
  const tickX = scaleX + thickness + 8;
  const scaleTitleLines = showColorbar
    ? wrapLabel(scaleTitle, Math.max(26, plotHeight - 4), colorbarTitle.measure)
    : [];
  const titleX =
    showColorbar && data.kind === "heatmap"
      ? tickX +
        colorbarTicks.measure(scalePercent(data.max)) +
        gap +
        colorbarTitle.size
      : scaleX;
  const scaleWidth = showColorbar
    ? Math.ceil(
        titleX -
          scaleX +
          (scaleTitleLines.length - 1) * colorbarTitle.spacing +
          colorbarTitle.size * 0.3,
      )
    : 0;
  const width =
    (data.kind === "heatmap"
      ? scaleX + scaleWidth
      : x + plotWidth + measure(percent(1)) / 2) + padding;
  const colors = figurePalettes[options.palette];
  const stops = colors.map(rgbFromHex);
  const content: string[] = [];
  let y = padding;
  function heading(value: string) {
    const lines = wrapLabel(value, width - 2 * padding, measureCaption);
    content.push(caption(lines, padding, y + captionSize));
    y += lines.length * captionHeight + gap;
  }
  function drawVerticalTitle(top: number, bottom: number) {
    content.push(
      `<g data-axis-title="vertical" transform="translate(${padding + axes.size},${(top + bottom) / 2}) rotate(-90)">${axes.label(verticalTitle, 0, 0, 'text-anchor="middle"')}</g>`,
    );
  }
  function drawHorizontalTitle(title: string) {
    const lines = wrapLabel(title, plotWidth, axes.measure);
    content.push(
      axes.label(
        lines,
        x + plotWidth / 2,
        y + axes.size,
        'data-axis-title="horizontal" text-anchor="middle"',
      ),
    );
    y += (lines.length - 1) * axes.spacing + axes.size * 1.25;
  }
  if (options.caption) heading(options.caption);
  if (data.kind === "heatmap") {
    if (options.showSlices !== false) {
      for (const slice of data.slice) {
        if (options.hiddenSlices.includes(slice.id)) continue;
        const lines = wrapLabel(
          slice.label,
          width - 2 * padding,
          slices.measure,
        );
        content.push(slices.label(lines, padding, y + slices.size));
        y += lines.length * slices.spacing + gap;
      }
    }
    if (showColorbar) y += Math.ceil(colorbarTicks.size * 0.45);
    const top = y;
    const colWidth = squareSize;
    for (let i = rows.length - 1; i >= 0; i--) {
      const lines = rows[i];
      const rowHeight = squareSize;
      const center = y + rowHeight / 2 + fontSize / 3;
      content.push(
        label(
          lines,
          x - 8,
          center - ((lines.length - 1) * lineHeight) / 2,
          'text-anchor="end"',
        ),
      );
      for (const [j, probability] of data.probabilities[i].entries()) {
        const start = x + j * colWidth;
        const rgb = paletteColor(stops, data.max ? probability / data.max : 0);
        content.push(
          `<rect data-cell="${i}-${j}" x="${start}" y="${y}" width="${colWidth}" height="${rowHeight}" fill="rgb(${rgb.join(",")})" stroke="white" />`,
        );
        if (data.showValues)
          content.push(
            label(
              [percent(probability)],
              start + colWidth / 2,
              center,
              `text-anchor="middle" fill="${contrastText(rgb)}"`,
            ),
          );
      }
      y += rowHeight;
    }
    const bottom = y;
    drawVerticalTitle(top, bottom);
    if (showColorbar) {
      const barHeight = Math.max(
        colorbarTicks.spacing,
        (bottom - top) * (options.colorbarLength ?? 1),
      );
      const barTop = top + (bottom - top - barHeight) / 2;
      const barBottom = barTop + barHeight;
      const gradient = colors
        .map(
          (color, i) =>
            `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`,
        )
        .join("");
      content.push(
        `<defs><linearGradient id="probability-scale" x1="0%" y1="100%" x2="0%" y2="0%">${gradient}</linearGradient></defs>`,
      );
      content.push(
        colorbarTitle.label(
          scaleTitleLines,
          0,
          0,
          `text-anchor="middle" transform="translate(${titleX},${(barTop + barBottom) / 2}) rotate(-90)"`,
        ),
      );
      content.push(
        `<rect data-colorbar="" x="${scaleX}" y="${barTop}" width="${thickness}" height="${barHeight}" fill="${data.max ? "url(#probability-scale)" : colors[0]}" stroke="#b4bfc6" stroke-width="0.5" />`,
      );
      if (data.max) {
        content.push(
          colorbarTicks.label(
            [scalePercent(data.max)],
            tickX,
            barTop + colorbarTicks.size * 0.35,
          ),
        );
        if (barHeight >= 3 * colorbarTicks.spacing)
          content.push(
            colorbarTicks.label(
              [scalePercent(data.max / 2)],
              tickX,
              (barTop + barBottom) / 2 + colorbarTicks.size * 0.35,
            ),
          );
      }
      content.push(
        colorbarTicks.label(
          [scalePercent(0)],
          tickX,
          barBottom + colorbarTicks.size * 0.35,
        ),
      );
    }
    if (rotate) {
      for (const [j, lines] of columns.entries()) {
        const center = x + (j + 0.5) * colWidth;
        const offset = ((lines.length - 1) * lineHeight) / 2;
        content.push(
          `<g transform="translate(${center},${y + gap}) rotate(-90)">${label(lines, 0, -offset + fontSize / 3, 'text-anchor="end"')}</g>`,
        );
      }
      y += Math.ceil(Math.max(...columns.flat().map(measure))) + 2 * gap;
    } else {
      for (const [j, lines] of columns.entries())
        content.push(
          label(
            lines,
            x + (j + 0.5) * colWidth,
            y + fontSize + gap,
            'text-anchor="middle"',
          ),
        );
      y += lineHeight + 2 * gap;
    }
    drawHorizontalTitle(data.columnAxis);
  } else {
    const series = [
      {
        name: "Prior",
        color: options.palette === "teal" ? "#677e97" : colors[0],
      },
      {
        name: "Posterior",
        color: options.palette === "teal" ? "#146a69" : colors.at(-1)!,
      },
    ];
    y += fontSize;
    for (const [i, item] of series.entries()) {
      const start = x + i * (measure("Posterior") + 18 + gap);
      content.push(
        `<rect x="${start}" y="${y - 10}" width="12" height="12" fill="${item.color}"/>`,
      );
      content.push(label([item.name], start + 18, y));
    }
    y += gap + 4;
    const top = y;
    const bars: string[] = [];
    for (const [i, lines] of rows.entries()) {
      const rowHeight = Math.max(30, lines.length * lineHeight + 8);
      const center = y + rowHeight / 2;
      bars.push(
        label(
          lines,
          x - 8,
          center + fontSize / 3 - ((lines.length - 1) * lineHeight) / 2,
          'text-anchor="end"',
        ),
      );
      for (const [j, p] of [
        data.states[i].prior,
        data.states[i].posterior,
      ].entries()) {
        bars.push(
          `<rect x="${x}" y="${center - 11 + j * 12}" width="${p * plotWidth}" height="10" fill="${series[j].color}"><title>${series[j].name} ${percent(p)}</title></rect>`,
        );
      }
      y += rowHeight;
    }
    for (let i = 0; i <= 4; i++) {
      const tick = x + (i * plotWidth) / 4;
      content.push(
        `<path d="M${tick} ${top}V${y}" fill="none" stroke="#d8dfe4" />`,
      );
      content.push(
        label([percent(i / 4)], tick, y + lineHeight, 'text-anchor="middle"'),
      );
    }
    content.push(...bars);
    drawVerticalTitle(top, y);
    y += lineHeight + gap;
    drawHorizontalTitle("Probability");
  }
  return finishFigure(
    content,
    width,
    y + padding,
    widthMm,
    options,
    data.kind === "heatmap"
      ? scaleTitle + " heatmap"
      : "Prior and posterior probabilities by state",
    fontSize,
  );
}
