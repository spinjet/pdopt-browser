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
}

function figureTypography(options: FigureOptions) {
  const fontSize = Math.round(1300 * (options.axisScale ?? 1)) / 100;
  const lineHeight = Math.ceil((fontSize * 16) / 13);
  const captionSize = Math.round(1300 * (options.captionScale ?? 1)) / 100;
  const captionHeight = Math.ceil((captionSize * 16) / 13);
  const padding = options.compact ? 6 : 20;
  const gap = options.compact ? 4 : 10;
  const context = document.createElement("canvas").getContext("2d");
  function measure(text: string, size: number) {
    if (!context) return text.length * size * 0.62;
    context.font = `${size}px ${font}`;
    return context.measureText(text).width;
  }
  return {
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

export function renderCubePlot(
  data: CubeFigure,
  palette: FigurePalette,
  digits?: number,
  withTitles = false,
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
  for (const [i, end] of scene.axisEnds.entries()) {
    elements.push(
      line(
        scene.origin,
        end,
        `stroke="${cubeAxisColours[i]}" stroke-width="2.5"`,
      ),
    );
    elements.push(
      svgLabel(
        [cubeAxisNames[i]],
        end.x + 5,
        end.y - 5,
        `fill="${cubeAxisColours[i]}" font-weight="bold"`,
      ),
    );
  }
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
      `<polygon data-cube-cell="${face.index}" points="${polygon}" fill="rgb(${rgb.join(",")})" stroke="#526b79" stroke-width="0.8">${withTitles ? `<title>${escapeXml(title)} · ${probabilityPercent(face.probability, digits)}</title>` : ""}</polygon>`,
    );
  }
  return elements.join("");
}

function renderCubeFigure(
  data: CubeFigure,
  widthMm: number,
  options: FigureOptions,
) {
  const {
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
  let left = 0,
    top = 0,
    right = cubePlotSize,
    bottom = cubePlotSize;
  if (options.compact) {
    const scene = cubeScene(data);
    const corners = scene.edges.flat();
    left = Math.max(0, Math.floor(Math.min(...corners.map(({ x }) => x))) - 2);
    right = Math.min(
      cubePlotSize,
      Math.ceil(
        Math.max(
          ...corners.map(({ x }) => x),
          ...scene.axisEnds.map(({ x }) => x + fontSize + 8),
        ),
      ) + 2,
    );
    top = Math.max(
      0,
      Math.floor(
        Math.min(
          ...corners.map(({ y }) => y),
          ...scene.axisEnds.map(({ y }) => y - fontSize - 6),
        ),
      ) - 2,
    );
    bottom = Math.min(
      cubePlotSize,
      Math.ceil(Math.max(...corners.map(({ y }) => y))) + 2,
    );
  }
  const plotWidth = right - left;
  const plotHeight = bottom - top;
  const sideWidth = Math.max(options.compact ? 155 : 220, fontSize * 10);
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
    `<svg x="${padding}" y="${plotTop}" width="${plotWidth}" height="${plotHeight}" viewBox="${left} ${top} ${plotWidth} ${plotHeight}" overflow="hidden">${renderCubePlot(data, options.palette, options.digits, true)}</svg>`,
  );
  const normal = data.axes[data.normal];
  heading(
    data.mode === "solid"
      ? "Solid cube"
      : `${data.mode === "slice" ? "Selected slice" : `Cutaway from ${data.cutSide}`} · ${normal.label} = ${normal.states[data.sliceIndex]}`,
    x,
    sideWidth,
    'font-weight="bold"',
  );
  for (const [i, axis] of data.axes.entries()) {
    heading(
      `${cubeAxisNames[i]} · ${axis.label}`,
      x,
      sideWidth,
      `fill="${cubeAxisColours[i]}" font-weight="bold"`,
    );
    heading(`${axis.states[0]} → ${axis.states.at(-1)}`, x, sideWidth);
  }
  if (data.minProbability > 0)
    heading(
      `Minimum joint probability · ${probabilityPercent(data.minProbability, options.digits)}`,
      x,
      sideWidth,
    );
  heading("Joint probability", x, sideWidth);
  const colours = figurePalettes[options.palette];
  const percent = (p: number) => probabilityPercent(p, options.digits);
  const gradient = colours
    .map(
      (colour, i) =>
        `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`,
    )
    .join("");
  const scaleWidth = sideWidth;
  elements.push(
    `<defs><linearGradient id="cube-probability-scale">${gradient}</linearGradient></defs><rect data-colorbar="" x="${x}" y="${y}" width="${scaleWidth}" height="9" fill="${data.max ? "url(#cube-probability-scale)" : colours[0]}"/>`,
  );
  elements.push(label([percent(0)], x, y + 12 + fontSize));
  elements.push(
    label(
      [percent(data.max)],
      x + scaleWidth,
      y + 12 + fontSize,
      'text-anchor="end"',
    ),
  );
  const height = Math.max(plotTop + plotHeight, y + 12 + lineHeight) + padding;
  const heightMm = (widthMm * height) / width;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm.toFixed(4)}mm" viewBox="0 0 ${width} ${height}" role="img" aria-label="3D joint probability cube"><title>3D joint probability cube</title><rect width="100%" height="100%" fill="white"/><g font-family="${font}" font-size="${fontSize}" fill="#182b3b">${elements.join("")}</g></svg>`,
    heightMm,
    textPoints: (((fontSize * widthMm) / width) * 72) / 25.4,
  };
}

function renderHistogramFigure(
  data: ProbabilityHistogramData,
  widthMm: number,
  options: FigureOptions,
) {
  const {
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
  const left = Math.ceil(padding + lineHeight + tickWidth + 12);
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
    measure(probabilityTitle) * 1.1,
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
    fontSize +
    gap;
  const horizontal = wrapLabel(data.axis, plotWidth, measure);
  content.push(
    label(
      horizontal,
      left + plotWidth / 2,
      axisY,
      'data-axis-title="horizontal" font-weight="bold" text-anchor="middle"',
    ),
  );
  content.push(
    `<g data-axis-title="vertical" transform="translate(${padding + fontSize},${(top + bottom) / 2}) rotate(-90)">${label([probabilityTitle], 0, 0, 'text-anchor="middle" font-weight="bold"')}</g>`,
  );
  const height =
    axisY + (horizontal.length - 1) * lineHeight + fontSize * 0.25 + padding;
  const heightMm = (widthMm * height) / width;
  const title = `${probabilityTitle} by state`;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm.toFixed(4)}mm" viewBox="0 0 ${width} ${height}" role="img"><title>${title}</title><rect width="100%" height="100%" fill="white"/><g font-family="${font}" font-size="${fontSize}" fill="#182b3b">${content.join("")}</g></svg>`,
    heightMm,
    textPoints: (((fontSize * widthMm) / width) * 72) / 25.4,
  };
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
      (2.5 * fontSize) / rows.length,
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
    measure,
  );
  const x =
    padding + verticalTitle.length * lineHeight + rowLabelWidth + gap + 4;
  const scaleTitle =
    data.kind === "heatmap" && data.marginal
      ? "Marginal probability"
      : "Joint probability";
  const scaleX = x + plotWidth + gap + 5;
  const scaleWidth =
    data.kind === "heatmap"
      ? Math.ceil(
          Math.max(measure(scaleTitle), 24 + measure(percent(data.max))),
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
      `<g data-axis-title="vertical" transform="translate(${padding + fontSize},${(top + bottom) / 2}) rotate(-90)">${label(verticalTitle, 0, 0, 'text-anchor="middle" font-weight="bold"')}</g>`,
    );
  }
  function drawHorizontalTitle(title: string) {
    const lines = wrapLabel(title, plotWidth, measure);
    content.push(
      label(
        lines,
        x + plotWidth / 2,
        y + fontSize,
        'data-axis-title="horizontal" text-anchor="middle" font-weight="bold"',
      ),
    );
    y += (lines.length - 1) * lineHeight + fontSize * 1.25;
  }
  if (options.caption) heading(options.caption);
  if (data.kind === "heatmap") {
    for (const slice of data.slice)
      if (!options.hiddenSlices.includes(slice.id)) heading(slice.label);
    y += fontSize + gap;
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
    const gradient = colors
      .map(
        (color, i) =>
          `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`,
      )
      .join("");
    content.push(
      `<defs><linearGradient id="probability-scale" x1="0%" y1="100%" x2="0%" y2="0%">${gradient}</linearGradient></defs>`,
    );
    content.push(label([scaleTitle], scaleX, top - gap));
    content.push(
      `<rect data-colorbar="" x="${scaleX}" y="${top}" width="12" height="${bottom - top}" fill="${data.max ? "url(#probability-scale)" : colors[0]}" stroke="#b4bfc6" stroke-width="0.5" />`,
    );
    if (data.max) {
      content.push(
        label([percent(data.max)], scaleX + 20, top + fontSize * 0.8),
      );
      if (bottom - top >= 4 * fontSize)
        content.push(
          label([percent(data.max / 2)], scaleX + 20, (top + bottom) / 2 + 4),
        );
    }
    content.push(label([percent(0)], scaleX + 20, bottom));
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
  const height = y + padding;
  const heightMm = (widthMm * height) / width;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm.toFixed(4)}mm" viewBox="0 0 ${width} ${height}" role="img"><title>${data.kind === "heatmap" ? `${scaleTitle} heatmap` : "Prior and posterior probabilities by state"}</title><rect width="100%" height="100%" fill="white"/><g font-family="${font}" font-size="${fontSize}" fill="#182b3b">${content.join("")}</g></svg>`;
  return {
    svg,
    heightMm,
    textPoints: (((fontSize * widthMm) / width) * 72) / 25.4,
  };
}
