<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { stateLabel, type Project } from "./domain";
import type { JointResult } from "./engine";
import QueryFigureExport from "./QueryFigureExport.vue";
import QueryCube from "./QueryCube.vue";
import QueryHistogram from "./QueryHistogram.vue";
import { marginalizeJoint } from "./query-marginal";
import {
  cubeAxisOrder,
  defaultCubeRotation,
  type CubeFigure,
  type CubeNormal,
  type CubeMode,
} from "./query-cube";
import Papa from "papaparse";
import { download } from "./files";
import {
  heatmapColor,
  heatmapText,
  probabilityPercent,
  figurePalettes,
  type QueryFigureData,
  type ProbabilityHistogramData,
} from "./query-figure";
const props = defineProps<{
  project: Project;
  result: JointResult;
  current: boolean;
  formatCaption: (targetIds: string[], includeEvidence?: boolean) => string;
}>();
const emit = defineEmits<{
  palette: [NonNullable<Project["heatmapPalette"]>];
  digits: [number];
}>();
const palette = computed(() => props.project.heatmapPalette ?? "Blues");
const gradient = computed(
  () => `linear-gradient(to right, ${figurePalettes[palette.value].join(",")})`,
);
const digits = computed(() => props.project.probabilityDecimalPlaces ?? 3);
const percent = (p: number) => probabilityPercent(p, digits.value);
const presentation = ref<
  "diagram" | "cube" | "table" | "marginal1" | "marginal2"
>("diagram");
const marginalAxis = ref(0);
const showPriorMarginal = ref(false);
const showsHeatmap = computed(
  () =>
    presentation.value === "marginal2" ||
    (presentation.value === "diagram" && props.result.shape.length > 1),
);
const rotation = ref({ ...defaultCubeRotation });
const zoom = ref(1);
const transparency = ref(0);
const cubeMode = ref<CubeMode>("solid");
const cutSide = ref<"low" | "high">("high");
const thresholdPercentOfMax = ref(0);
const rowAxis = ref(0),
  columnAxis = ref(1);
const sliceStates = ref<number[]>([]);
const showValues = ref(false);
const selectedCell = ref({ row: 0, col: 0 });
const hoveredCell = ref<{ row: number; col: number }>();
const heatmapViewport = ref<HTMLElement>();
const heatmapHeight = ref(300);
watch(heatmapViewport, (viewport, _, onCleanup) => {
  if (!viewport) return;
  const observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.height)
      heatmapHeight.value = entry.contentRect.height;
  });
  observer.observe(viewport);
  onCleanup(() => observer.disconnect());
});
const filters = ref<Record<string, string>>({}),
  page = ref(0),
  sort = ref("probability");
watch(
  () => props.result,
  () => {
    filters.value = {};
    const dimensions = props.result.shape.length;
    if (
      (presentation.value === "cube" && dimensions !== 3) ||
      (presentation.value === "marginal1" && dimensions < 2) ||
      (presentation.value === "marginal2" && dimensions < 3)
    )
      presentation.value = "diagram";
    marginalAxis.value = 0;
    showPriorMarginal.value = false;
    rotation.value = { ...defaultCubeRotation };
    zoom.value = 1;
    transparency.value = 0;
    cubeMode.value = "solid";
    cutSide.value = "high";
    thresholdPercentOfMax.value = 0;
    rowAxis.value = 0;
    columnAxis.value = 1;
    sliceStates.value = props.result.shape.map(() => 0);
    selectedCell.value = { row: 0, col: 0 };
    hoveredCell.value = undefined;
    page.value = 0;
  },
  { immediate: true },
);
watch([filters, sort], () => (page.value = 0), { deep: true });
const variables = computed(() =>
  props.result.targetIds.map((id) =>
    props.project.variables.find((v) => v.id === id)!,
  ),
);
const rows = computed(() =>
  props.result.posterior.map((probability, index) => {
    let rem = index;
    const states = Array(variables.value.length).fill(0);
    for (let i = states.length - 1; i >= 0; i--) {
      states[i] = rem % props.result.shape[i];
      rem = Math.floor(rem / props.result.shape[i]);
    }
    return { index, states, probability, prior: props.result.prior[index] };
  }),
);
const filtered = computed(() =>
  rows.value.filter((row) =>
    variables.value.every(
      (v, i) =>
        !filters.value[v.id] || Number(filters.value[v.id]) === row.states[i],
    ),
  ),
);
const ordered = computed(() =>
  [...filtered.value].sort(
    sort.value === "probability"
      ? (a, b) => b.probability - a.probability || a.index - b.index
      : (a, b) => a.index - b.index,
  ),
);
const visible = computed(() =>
  ordered.value.slice(page.value * 50, (page.value + 1) * 50),
);
function exportTable() {
  const columns =
    variables.value.length === 1
      ? ["State"]
      : variables.value.map((variable) => variable.label);
  const records = variables.value.length === 1 ? rows.value : ordered.value;
  const csv = Papa.unparse([
    [...columns, "Prior", "Posterior"],
    ...records.map((row) => [
      ...row.states.map((state, index) =>
        stateLabel(variables.value[index], state),
      ),
      row.prior,
      row.probability,
    ]),
  ]);
  download("pdopt-bn-query-table.csv", csv + "\r\n", "text/csv;charset=utf-8");
}
const mass = computed(() =>
  filtered.value.reduce((sum, r) => sum + r.probability, 0),
);
const max = computed(() =>
  props.result.posterior.reduce((peak, p) => Math.max(peak, p), 0),
);
const rowVariable = computed(() => variables.value[rowAxis.value]);
const columnVariable = computed(() => variables.value[columnAxis.value]);
const sliceAxes = computed(() =>
  variables.value
    .map((v, index) => ({ v, index }))
    .filter(
      ({ index }) => index !== rowAxis.value && index !== columnAxis.value,
    ),
);
function setAxis(axis: "row" | "column", index: number) {
  if (axis === "row") {
    if (index === columnAxis.value) columnAxis.value = rowAxis.value;
    rowAxis.value = index;
  } else {
    if (index === rowAxis.value) rowAxis.value = columnAxis.value;
    columnAxis.value = index;
  }
  selectedCell.value = { row: 0, col: 0 };
  hoveredCell.value = undefined;
}
const marginalHeatmap = computed(() =>
  presentation.value === "marginal2"
    ? marginalizeJoint(props.result, [rowAxis.value, columnAxis.value])
    : undefined,
);
const heatmapMax = computed(() =>
  marginalHeatmap.value
    ? Math.max(...marginalHeatmap.value.posterior)
    : max.value,
);
function cell(row: number, col: number) {
  const marginal = marginalHeatmap.value;
  if (marginal) return marginal.posterior[row * marginal.shape[1] + col];
  const index = props.result.shape.reduce(
    (offset, size, axis) =>
      offset * size +
      (axis === rowAxis.value
        ? row
        : axis === columnAxis.value
          ? col
          : sliceStates.value[axis]),
    0,
  );
  return props.result.posterior[index];
}
function cellDescription(row: number, col: number) {
  return (
    rowVariable.value.label +
    ": " +
    stateLabel(rowVariable.value, row) +
    " · " +
    columnVariable.value.label +
    ": " +
    stateLabel(columnVariable.value, col) +
    " · " +
    percent(cell(row, col))
  );
}
const inspectedCell = computed(() => hoveredCell.value ?? selectedCell.value);
function cellKeys(event: KeyboardEvent, row: number, col: number) {
  if (event.key === "ArrowUp") row++;
  else if (event.key === "ArrowDown") row--;
  else if (event.key === "ArrowLeft") col--;
  else if (event.key === "ArrowRight") col++;
  else return;
  event.preventDefault();
  row = Math.max(0, Math.min(rowVariable.value.states.length - 1, row));
  col = Math.max(0, Math.min(columnVariable.value.states.length - 1, col));
  const table = (event.currentTarget as HTMLElement).closest("table");
  table
    ?.querySelector<HTMLElement>('[data-cell="' + row + "-" + col + '"]')
    ?.focus();
}
const labels = (v: Project["variables"][number]) =>
  v.states.map((_, index) => stateLabel(v, index));
function setCubeNormal(normal: CubeNormal) {
  const [column, row] = cubeAxisOrder.filter((_, axis) => axis !== normal);
  setAxis("column", column);
  setAxis("row", row);
}
const cubeFigure = computed<CubeFigure>(() => {
  const depthAxis = sliceAxes.value[0].index;
  const axis = (index: number) => ({
    index,
    label: variables.value[index].label,
    states: labels(variables.value[index]),
  });
  return {
    kind: "cube",
    axes: [
      axis(cubeAxisOrder[0]),
      axis(cubeAxisOrder[1]),
      axis(cubeAxisOrder[2]),
    ],
    shape: props.result.shape,
    probabilities: props.result.posterior,
    max: max.value,
    minProbability: max.value * (thresholdPercentOfMax.value / 100),
    normal: cubeAxisOrder.indexOf(depthAxis as 0 | 1 | 2) as CubeNormal,
    sliceIndex: sliceStates.value[depthAxis],
    mode: cubeMode.value,
    cutSide: cutSide.value,
    rotation: rotation.value,
    zoom: zoom.value,
    transparency: transparency.value / 100,
  };
});
const barFigure = computed<
  Extract<QueryFigureData, { kind: "bars" }> | undefined
>(() => {
  const single = variables.value.length === 1;
  if (!single && presentation.value !== "marginal1") return;
  const variable = variables.value[single ? 0 : marginalAxis.value];
  const { prior, posterior } = single
    ? props.result
    : marginalizeJoint(props.result, [marginalAxis.value]);
  return {
    kind: "bars",
    axis: variable.label,
    states: labels(variable).map((label, index) => ({
      label,
      prior: prior[index],
      posterior: posterior[index],
    })),
  };
});
const histogram = computed<ProbabilityHistogramData | undefined>(() => {
  if (presentation.value !== "marginal1" || !barFigure.value) return;
  return {
    ...barFigure.value,
    kind: "histogram",
    distribution: showPriorMarginal.value ? "prior" : "posterior",
  };
});
const priorCaption = computed(() =>
  histogram.value
    ? props.formatCaption([variables.value[marginalAxis.value].id], false)
    : undefined,
);
const figureCaption = computed(() => {
  const targetIds =
    presentation.value === "marginal1"
      ? [variables.value[marginalAxis.value].id]
      : (marginalHeatmap.value?.targetIds ?? props.result.targetIds);
  return props.formatCaption(targetIds);
});
const figure = computed<QueryFigureData>(() => {
  if (presentation.value === "cube") return cubeFigure.value;
  if (histogram.value) return histogram.value;
  if (barFigure.value) return barFigure.value;
  const rowLabels = labels(rowVariable.value);
  const columnLabels = labels(columnVariable.value);
  return {
    kind: "heatmap",
    rowAxis: rowVariable.value.label,
    columnAxis: columnVariable.value.label,
    rows: rowLabels,
    columns: columnLabels,
    probabilities: rowLabels.map((_, i) =>
      columnLabels.map((_, j) => cell(i, j)),
    ),
    max: heatmapMax.value,
    marginal: !!marginalHeatmap.value,
    showValues: showValues.value,
    slice: marginalHeatmap.value
      ? []
      : sliceAxes.value.map(({ v, index }) => ({
          id: v.id,
          label: `${v.label} = ${stateLabel(v, sliceStates.value[index])}`,
        })),
  };
});
</script>
<template>
  <div
    class="query-result"
    :class="{
      'stale-results': !current,
      'heatmap-result': showsHeatmap,
      'histogram-result': !!histogram,
    }"
  >
    <p v-if="!current" class="outdated-label">
      Outdated results — run inference again
    </p>
    <div class="view-switch" role="group" aria-label="Query presentation">
      <button
        :aria-pressed="presentation === 'diagram'"
        @click="presentation = 'diagram'"
      >
        Diagram
      </button>
      <button
        v-if="variables.length === 3"
        :aria-pressed="presentation === 'cube'"
        @click="presentation = 'cube'"
      >
        3D view
      </button>
      <button
        v-if="variables.length > 2"
        :aria-pressed="presentation === 'marginal2'"
        @click="presentation = 'marginal2'"
      >
        2D marginal
      </button>
      <button
        v-if="variables.length > 1"
        :aria-pressed="presentation === 'marginal1'"
        @click="presentation = 'marginal1'"
      >
        1D marginal
      </button>
      <button
        :aria-pressed="presentation === 'table'"
        @click="presentation = 'table'"
      >
        Table
      </button>
      <button
        v-if="presentation === 'table'"
        type="button"
        @click="exportTable"
      >
        Export table CSV
      </button>
    </div>
    <QueryHistogram v-if="histogram" :data="histogram" :digits="digits" />
    <template v-else-if="barFigure">
      <div v-if="presentation !== 'table'" class="chart-legend">
        <span class="prior-key"></span>Prior
        <span class="posterior-key"></span>Posterior
      </div>
      <table class="marginal-table">
        <thead>
          <tr>
            <th>State</th>
            <th>Prior</th>
            <th>Posterior</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(state, index) in barFigure.states" :key="index">
            <th scope="row">{{ state.label }}</th>
            <td>
              <div
                v-if="presentation !== 'table'"
                class="prob-bar prior"
                :style="{ width: `${state.prior * 100}%` }"
              ></div>
              {{ percent(state.prior) }}
            </td>
            <td>
              <div
                v-if="presentation !== 'table'"
                class="prob-bar posterior"
                :style="{ width: `${state.posterior * 100}%` }"
              ></div>
              {{ percent(state.posterior) }}
            </td>
          </tr>
        </tbody>
      </table>
    </template>
    <template v-else-if="presentation !== 'table'">
      <div v-if="showsHeatmap" class="heatmap-toolbar">
        <template v-if="variables.length > 2">
          <label
            >Rows
            <select
              :value="rowAxis"
              @change="
                setAxis(
                  'row',
                  Number(($event.target as HTMLSelectElement).value),
                )
              "
            >
              <option v-for="(v, i) in variables" :key="v.id" :value="i">
                {{ v.label }}
              </option>
            </select>
          </label>
          <label
            >Columns
            <select
              :value="columnAxis"
              @change="
                setAxis(
                  'column',
                  Number(($event.target as HTMLSelectElement).value),
                )
              "
            >
              <option v-for="(v, i) in variables" :key="v.id" :value="i">
                {{ v.label }}
              </option>
            </select>
          </label>
          <label
            v-for="{ v, index } in marginalHeatmap ? [] : sliceAxes"
            :key="v.id"
            >{{ v.label }}
            <select v-model.number="sliceStates[index]">
              <option v-for="(_, i) in v.states" :key="i" :value="i">
                {{ stateLabel(v, i) }}
              </option>
            </select>
          </label>
        </template>
        <div id="heatmap-caption" class="heatmap-caption">
          {{ marginalHeatmap ? "Marginal probability" : "Joint probability" }} ·
          {{ rowVariable.label }} by
          {{ columnVariable.label }}
        </div>
        <div
          class="heatmap-scale"
          :aria-label="
            marginalHeatmap
              ? 'Marginal probability scale'
              : 'Joint probability scale'
          "
        >
          <span>{{ percent(0) }}</span
          ><span
            class="heatmap-gradient"
            :style="{ background: gradient }"
          ></span
          ><span>{{ percent(heatmapMax) }}</span>
        </div>
      </div>
      <QueryCube
        v-if="presentation === 'cube'"
        v-model:rotation="rotation"
        v-model:zoom="zoom"
        v-model:transparency="transparency"
        v-model:mode="cubeMode"
        v-model:cut-side="cutSide"
        v-model:threshold-percent-of-max="thresholdPercentOfMax"
        :data="cubeFigure"
        @normal="setCubeNormal"
        @slice="sliceStates[sliceAxes[0].index] = $event"
        :palette="palette"
        :digits="digits"
      />
      <template v-else>
        <p v-if="marginalHeatmap" class="tiny muted">
          Summed across {{ sliceAxes.map(({ v }) => v.label).join(", ") }}.
        </p>
        <p v-else-if="sliceAxes.length" class="tiny muted">
          This slice shows joint probabilities on the scale of the full
          distribution.
        </p>
        <div
          ref="heatmapViewport"
          class="heatmap-scroll"
          @mouseleave="hoveredCell = undefined"
        >
          <table
            class="joint-heatmap"
            aria-labelledby="heatmap-caption"
            :style="{
              '--heatmap-columns': columnVariable.states.length,
              '--heatmap-rows': rowVariable.states.length,
              '--heatmap-height': heatmapHeight + 'px',
            }"
          >
            <colgroup>
              <col class="heatmap-axis-title-column" />
              <col class="heatmap-row-axis" />
              <col v-for="(_, j) in columnVariable.states" :key="j" />
            </colgroup>
            <thead>
              <tr>
                <td colspan="2"></td>
                <th
                  v-for="(_, j) in columnVariable.states"
                  :key="j"
                  scope="col"
                >
                  <span :title="stateLabel(columnVariable, j)">{{
                    stateLabel(columnVariable, j)
                  }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="i in rowVariable.states.map(
                  (_, j) => rowVariable.states.length - 1 - j,
                )"
                :key="i"
              >
                <th
                  v-if="i === rowVariable.states.length - 1"
                  :rowspan="rowVariable.states.length"
                  class="heatmap-vertical-title"
                >
                  <div>{{ rowVariable.label }}</div>
                </th>
                <th scope="row">
                  <span :title="stateLabel(rowVariable, i)">{{
                    stateLabel(rowVariable, i)
                  }}</span>
                </th>
                <td v-for="(_, j) in columnVariable.states" :key="j">
                  <button
                    :data-cell="i + '-' + j"
                    :aria-label="cellDescription(i, j)"
                    :title="percent(cell(i, j))"
                    :aria-pressed="
                      selectedCell.row === i && selectedCell.col === j
                    "
                    :tabindex="
                      selectedCell.row === i && selectedCell.col === j ? 0 : -1
                    "
                    :style="{
                      background: heatmapColor(cell(i, j), heatmapMax, palette),
                      color: heatmapText(cell(i, j), heatmapMax, palette),
                    }"
                    @mouseenter="hoveredCell = { row: i, col: j }"
                    @focus="
                      selectedCell = { row: i, col: j };
                      hoveredCell = undefined;
                    "
                    @click="selectedCell = { row: i, col: j }"
                    @keydown="cellKeys($event, i, j)"
                  >
                    {{ showValues ? percent(cell(i, j)) : "" }}
                  </button>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="2"></td>
                <th :colspan="columnVariable.states.length">
                  {{ columnVariable.label }}
                </th>
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="heatmap-detail">
          {{ cellDescription(inspectedCell.row, inspectedCell.col) }}
        </p>
      </template>
    </template>
    <div
      :class="
        presentation !== 'table' ? 'figure-toolbar' : 'table-format-control'
      "
      role="group"
      :aria-label="
        presentation !== 'table' ? 'Figure controls' : 'Table formatting'
      "
    >
      <QueryFigureExport
        v-if="presentation !== 'table'"
        :data="figure"
        :caption="figureCaption"
        :prior-caption="priorCaption"
        :heatmap-palette="palette"
        :digits="digits"
      />
      <label class="result-inline digits-control"
        >Decimal places
        <input
          type="number"
          min="0"
          max="8"
          step="1"
          :value="digits"
          @change="
            (e) => {
              const input = e.target as HTMLInputElement;
              const value = input.valueAsNumber;
              if (Number.isInteger(value) && value >= 0 && value <= 8)
                emit('digits', value);
              else input.value = String(digits);
            }
          "
        />
      </label>
      <template v-if="histogram">
        <label class="result-inline"
          >Marginal variable
          <select v-model.number="marginalAxis">
            <option
              v-for="(variable, index) in variables"
              :key="variable.id"
              :value="index"
            >
              {{ variable.label }}
            </option>
          </select>
        </label>
        <label class="check"
          ><input type="checkbox" v-model="showPriorMarginal" />Show
          prior</label
        >
      </template>
      <template v-if="showsHeatmap || presentation === 'cube'">
        <label v-if="showsHeatmap" class="check"
          ><input type="checkbox" v-model="showValues" />Show values</label
        >
        <label class="result-inline"
          >Heatmap palette
          <select
            :value="palette"
            @change="
              emit(
                'palette',
                ($event.target as HTMLSelectElement).value as typeof palette,
              )
            "
          >
            <option
              v-for="(_, name) in figurePalettes"
              :key="name"
              :value="name"
            >
              {{ name }}
            </option>
          </select>
        </label>
      </template>
    </div>
    <template v-if="variables.length > 1 && presentation === 'table'">
      <fieldset v-if="variables.length >= 3" class="combination-filters">
        <legend>Filter combinations</legend>
        <label v-for="v in variables" :key="v.id" class="field"
          >{{ v.label
          }}<select v-model="filters[v.id]">
            <option value="">All states</option>
            <option v-for="(_, k) in v.states" :key="k" :value="String(k)">
              {{ stateLabel(v, k) }}
            </option>
          </select></label
        >
      </fieldset>
      <div class="table-controls">
        <label
          >Sort combinations<select v-model="sort">
            <option value="probability">Posterior, highest first</option>
            <option value="state">State order</option>
          </select></label
        ><span
          >Displayed probability mass: {{ percent(mass) }} ·
          {{ filtered.length }} combinations</span
        >
      </div>
      <div class="joint-table-scroll">
        <table class="combination-table">
          <caption>
            Joint distribution table
          </caption>
          <thead>
            <tr>
              <th v-for="v in variables" :key="v.id" scope="col">
                {{ v.label }}
              </th>
              <th>Prior</th>
              <th>Posterior</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visible" :key="row.index">
              <th v-for="(v, i) in variables" :key="v.id">
                {{ stateLabel(v, row.states[i]) }}
              </th>
              <td>{{ percent(row.prior) }}</td>
              <td :title="percent(row.probability)">
                {{ percent(row.probability) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pagination">
        <button @click="page--" :disabled="page === 0">Previous</button
        ><span
          >Page {{ page + 1 }} of
          {{ Math.max(1, Math.ceil(filtered.length / 50)) }}</span
        ><button @click="page++" :disabled="(page + 1) * 50 >= filtered.length">
          Next
        </button>
      </div>
      <p v-if="variables.length >= 3" class="tiny muted">
        Filters do not renormalise probabilities. The CSV includes every
        filtered row.
      </p>
    </template>
  </div>
</template>
