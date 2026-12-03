<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useProject } from "./store";
import { datasetAxes, observedRows } from "./observed-sampling";
import type { AnalyticsTable, StudyValue } from "./domain";
import StudyScatter from "./StudyScatter.vue";
import { csvCell, download } from "./files";
const st = useProject();
const compare = ref("");
const selected = ref<Set<string>>();
const category = ref("");
const axis = ref("");
const page = ref(0);
const view = ref<"distribution" | "scatter" | "table">("distribution");
const input = computed<AnalyticsTable | undefined>(() => {
  if (!st.dataset) return;
  const axes = datasetAxes(st.project, st.dataset).map((item) => ({
    ...item,
    origin: "observed" as const,
  }));
  return {
    id: "input",
    name: st.dataset.name,
    axes,
    rows: observedRows(st.project, st.dataset, axes).map((row, index) => ({
      id: String(index + 1),
      values: Object.fromEntries(axes.map(({ id }, i) => [id, row[i]])),
    })),
  };
});
const archiveSources = computed<AnalyticsTable[]>(() =>
  (st.project.studyArchives ?? []).flatMap((archive) =>
    archive.runs.map((run) => {
      const used = new Set(
        run.designs.flatMap((row) => [
          ...Object.keys(row.inputs),
          ...Object.keys(row.predicted.outputs),
        ]),
      );
      return {
        id: archive.id + "-" + run.domain,
        name:
          (run.domain === "full" ? "Full domain" : "Query-reduced domain") +
          " · " +
          new Date(archive.created).toLocaleString(),
        axes: archive.problem.snapshot.variables
          .filter((v) => used.has(v.id))
          .map((v) => ({
            id: v.id,
            label: v.label,
            categories:
              v.representation === "categorical" ? v.states : undefined,
            origin:
              archive.problem.nodes[v.id].role === "fixed"
                ? "fixed"
                : archive.problem.nodes[v.id].role === "input"
                  ? "sampled"
                  : "predicted",
          })),
        rows: run.designs.map((row) => ({
          id: row.id,
          values: { ...row.inputs, ...row.predicted.outputs },
        })),
      };
    }),
  ),
);
const tables = computed(() => [
  ...(input.value ? [input.value] : []),
  ...(st.project.analyticsTables ?? []),
  ...archiveSources.value,
]);
const first = computed(
  () =>
    tables.value.find((table) => table.id === st.analyticsSource) ??
    tables.value[0],
);
const second = computed(() =>
  tables.value.find(
    (table) => table.id === compare.value && table.id !== first.value?.id,
  ),
);
const active = computed(() =>
  [first.value, second.value].filter(
    (table): table is AnalyticsTable => !!table,
  ),
);
const axes = computed(() =>
  (first.value?.axes ?? []).filter(
    (column) =>
      !second.value ||
      second.value.axes.some(
        (other) =>
          other.id === column.id &&
          other.label === column.label &&
          !!other.categories === !!column.categories,
      ),
  ),
);
const currentAxis = computed(
  () => axes.value.find((item) => item.id === axis.value) ?? axes.value[0],
);
const points = computed(() =>
  active.value.flatMap((table, i) =>
    table.rows.map((row) => ({
      id: table.id + "/" + row.id,
      values: row.values,
      observed: i === 0,
      source: table.name,
      rowId: row.id,
    })),
  ),
);
const visible = computed(() =>
  points.value.filter(
    (point) =>
      (!selected.value || selected.value.has(point.id)) &&
      (!category.value ||
        String(point.values[currentAxis.value?.id]) === category.value),
  ),
);
const selection = computed(() => new Set(visible.value.map(({ id }) => id)));
const categories = computed(() => currentAxis.value?.categories ?? []);
const bins = computed(() => {
  if (!currentAxis.value) return [];
  const id = currentAxis.value.id;
  const values = visible.value
    .map((row) => row.values[id])
    .filter((value) => value !== "" && value !== undefined);
  let min = Infinity,
    max = -Infinity;
  for (const value of values)
    if (typeof value === "number") {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  const numeric =
    !categories.value.length &&
    min < Infinity &&
    values.every((value) => typeof value === "number");
  const labels = categories.value.length
    ? categories.value
    : numeric
      ? Array.from({ length: min === max ? 1 : 12 }, (_, i) =>
          min === max
            ? String(min)
            : [min + ((max - min) * i) / 12, min + ((max - min) * (i + 1)) / 12]
                .map((value) => Number(value.toPrecision(4)))
                .join(" – "),
        )
      : [...new Set(values.map(String))].slice(0, 100);
  const group = (value: StudyValue) =>
    !numeric || typeof value !== "number" || min === max
      ? labels.indexOf(String(value))
      : Math.min(11, Math.floor((12 * (value - min)) / (max - min)));
  const counts = active.value.map(() => Array<number>(labels.length).fill(0));
  for (const point of visible.value) {
    const value = point.values[id];
    if (value === undefined || value === "") continue;
    const index = group(value);
    if (index >= 0 && index < labels.length)
      counts[point.observed ? 0 : 1][index]++;
  }
  const totals = counts.map((row) =>
    row.reduce((sum, count) => sum + count, 0),
  );
  return labels.map((label, i) => ({
    label,
    shares: counts.map((row, j) => (totals[j] ? row[i] / totals[j] : 0)),
  }));
});
function clear() {
  selected.value = undefined;
  category.value = "";
  page.value = 0;
}
watch([first, second], clear);
watch(currentAxis, () => {
  category.value = "";
  page.value = 0;
});
watch(visible, () => {
  page.value = 0;
});
function exportRows() {
  const definitions = axes.value;
  const rows = [
    ["Source", "Row ID", ...definitions.map((column) => column.label)],
    ...visible.value.map((row) => [
      row.source,
      row.rowId,
      ...definitions.map(({ id }) => row.values[id] ?? ""),
    ]),
  ];
  download(
    "pdopt-analytics-selection.csv",
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n"),
    "text/csv",
  );
}
</script>

<template>
  <main
    id="analytics-panel"
    role="tabpanel"
    aria-labelledby="analytics-tab"
    class="results-workspace"
  >
    <div class="study-toolbar">
      <label class="field"
        >Source
        <select
          :value="first?.id"
          @change="
            st.analyticsSource = ($event.target as HTMLSelectElement).value
          "
        >
          <option v-for="table in tables" :key="table.id" :value="table.id">
            {{ table.name }}
          </option>
        </select>
      </label>
      <label class="field"
        >Compare with
        <select v-model="compare">
          <option value="">Single source</option>
          <option
            v-for="table in tables.filter((item) => item.id !== first?.id)"
            :key="table.id"
            :value="table.id"
          >
            {{ table.name }}
          </option>
        </select>
      </label>
    </div>
    <p v-if="!first">Attach a dataset or generate a sample or study run.</p>
    <p v-else-if="!axes.length">
      The selected sources have no matching columns with compatible names and
      encodings.
    </p>
    <template v-else>
      <div class="study-toolbar">
        <button
          v-for="mode in ['distribution', 'scatter', 'table'] as const"
          :key="mode"
          :aria-pressed="view === mode"
          @click="view = mode"
        >
          {{ mode[0].toUpperCase() + mode.slice(1) }}
        </button>
        <button @click="clear">Clear selection</button>
        <button :disabled="!visible.length" @click="exportRows">
          Download selected rows
        </button>
      </div>
      <div class="study-toolbar" role="status">
        <span v-for="table in active" :key="table.id">
          {{ table.name }} ·
          {{
            visible.filter((row) => row.id.startsWith(table.id + "/")).length
          }}
          of {{ table.rows.length }} selected
        </span>
      </div>
      <div class="study-toolbar">
        <label class="field"
          >Variable
          <select
            :value="currentAxis?.id"
            @change="axis = ($event.target as HTMLSelectElement).value"
          >
            <option v-for="column in axes" :key="column.id" :value="column.id">
              {{ column.label }}
            </option>
          </select>
        </label>
        <label v-if="categories.length" class="field"
          >Category
          <select v-model="category">
            <option value="">All categories</option>
            <option v-for="value in categories" :key="value">
              {{ value }}
            </option>
          </select>
        </label>
        <span v-if="currentAxis">{{
          active
            .map(
              (table) =>
                table.axes.find((column) => column.id === currentAxis?.id)
                  ?.origin ?? "unknown",
            )
            .join(" / ")
        }}</span>
      </div>
      <section
        v-if="view === 'distribution'"
        class="analytics-distribution"
        aria-label="Within-source distribution"
      >
        <table>
          <thead>
            <tr>
              <th>{{ currentAxis?.label }}</th>
              <th v-for="table in active" :key="table.id">{{ table.name }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(bin, index) in bins" :key="index">
              <th scope="row">{{ bin.label }}</th>
              <td v-for="(share, i) in bin.shares" :key="i">
                <meter
                  min="0"
                  max="1"
                  :value="share"
                  :aria-label="bin.label"
                ></meter>
                {{ (share * 100).toFixed(1) }}%
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <StudyScatter
        v-else-if="view === 'scatter'"
        :key="axes.map(({ id }) => id).join()"
        label="Source comparison"
        :axes="axes"
        :points="points"
        :selected="selection"
        :highlight="!!selected || !!category"
        :default-x="axes[0].id"
        :default-y="axes[1]?.id ?? axes[0].id"
        @select="selected = new Set($event)"
      />
      <section v-else aria-label="Analytics table">
        <div class="study-table">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Row</th>
                <th v-for="column in axes" :key="column.id">
                  {{ column.label }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in visible.slice(page * 50, (page + 1) * 50)"
                :key="row.id"
              >
                <td>{{ row.source }}</td>
                <th scope="row">{{ row.rowId }}</th>
                <td v-for="column in axes" :key="column.id">
                  {{ row.values[column.id] }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <button :disabled="page === 0" @click="page--">Previous</button>
        <button :disabled="(page + 1) * 50 >= visible.length" @click="page++">
          Next
        </button>
      </section>
    </template>
  </main>
</template>
