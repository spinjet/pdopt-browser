<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, watch } from "vue";
import SamplePredictions from "./SamplePredictions.vue";
import type { SampleOptions } from "./sampling";
import { useProject } from "./store";
import { zipSync, strToU8 } from "fflate";
import {
  observedPosterior,
  datasetAxes,
  observedRows,
} from "./observed-sampling";
import { csvCell, downloadBytes } from "./files";
import { defaultSamplingBounds, MAX_VISUAL_SAMPLES } from "./sampling";
const QuerySampleExplore = defineAsyncComponent(
  () => import("./QuerySampleExplore.vue"),
);
const props = defineProps<{ groupId: string }>(),
  st = useProject(),
  count = ref(1000),
  seed = ref(42),
  bounds = ref<Record<string, { min: number; max: number }>>({});
const variables = computed(
  () =>
    st.resultSnapshot?.queryGroups
      .find((g) => g.id === props.groupId)
      ?.targetIds.map((id) =>
        st.resultSnapshot!.variables.find((v) => v.id === id)!,
      )
      .filter((v) => v.binning) || [],
);
const sample =
  shallowRef<Awaited<ReturnType<typeof st.sampleForExploration>>>();
const generation = ref(0);
const generatedOptions = shallowRef<SampleOptions>();
const augmented = shallowRef<NonNullable<typeof sample.value>>();
const method = ref<"uniform" | "observed">("uniform");
const allowPartial = ref(false);
const sampleName = ref("");
const generationId = ref("");
const observedSource = computed(() => {
  const snapshot = st.resultSnapshot;
  const result = st.results?.groups[props.groupId];
  if (
    !snapshot ||
    !result ||
    !st.dataset ||
    snapshot.dataset?.hash !== st.dataset.hash
  )
    return undefined;
  return observedPosterior(snapshot, st.dataset, result);
});
const observedAvailable = computed(
  () => !!st.dataset && st.dataset.hash === st.resultSnapshot?.dataset?.hash,
);
const observedError = ref("");
const observedIndices = shallowRef<number[]>();
const readyToDraw = computed(
  () =>
    method.value === "uniform" ||
    (!!observedSource.value?.mass &&
      (observedSource.value.mass >= 1 - 1e-9 || allowPartial.value)),
);
watch([method, () => st.dataset?.hash, () => props.groupId], () => {
  allowPartial.value = false;
  observedIndices.value = undefined;
  sample.value = undefined;
  augmented.value = undefined;
});
function selectedObserved() {
  if (!st.dataset || !observedSource.value || !readyToDraw.value) return;
  const indices = observedSource.value.draw(count.value, seed.value);
  const rows = observedRows(st.resultSnapshot!, st.dataset);
  const axes = datasetAxes(st.resultSnapshot!, st.dataset);
  return { axes, rows: indices.map((i) => rows[i]), seed: seed.value, indices };
}
function analytics() {
  const data = augmented.value ?? sample.value;
  if (!data || !sampleName.value.trim()) return;
  try {
    const variables = new Map(
      st.resultSnapshot?.variables.map((v) => [v.id, v]),
    );
    const columns = data.axes.map((axis, i) => {
      const variable = variables.get(axis.id);
      const origin = observedIndices.value
        ? ("observed" as const)
        : i < sample.value!.axes.length
          ? ("sampled" as const)
          : axis.label.endsWith(" (fixed)")
            ? ("fixed" as const)
            : ("predicted" as const);
      return {
        ...axis,
        label: variable?.label ?? axis.label,
        categories:
          variable?.representation === "categorical"
            ? variable.states
            : axis.categories,
        origin,
      };
    });
    st.saveAnalytics({
      id: generationId.value,
      name: sampleName.value.trim(),
      seed: data.seed,
      datasetHash: st.resultSnapshot?.dataset?.hash,
      provenance: observedIndices.value
        ? "Posterior resampling of complete CSV rows"
        : "Seeded joint posterior with uniform bin draws",
      axes: columns,
      rows: data.rows.map((row, index) => ({
        id: observedIndices.value
          ? "draw-" + (index + 1) + "-row-" + (observedIndices.value[index] + 1)
          : "draw-" + (index + 1),
        values: Object.fromEntries(
          columns.map((axis, i) => {
            const variable = variables.get(axis.id);
            const labelIndex =
              variable?.stateLabels.indexOf(String(row[i])) ?? -1;
            return [
              axis.id,
              !observedIndices.value && axis.categories && labelIndex >= 0
                ? axis.categories[labelIndex]
                : row[i],
            ];
          }),
        ),
      })),
    });
  } catch (e) {
    observedError.value = (e as Error).message;
  }
}
function options() {
  return {
    count: count.value,
    seed: seed.value,
    bounds: JSON.parse(JSON.stringify(bounds.value)),
  };
}
watch(
  () => st.results,
  () => {
    sample.value = undefined;
    augmented.value = undefined;
  },
);
async function visualise() {
  const settings = options();
  observedError.value = "";
  let result: typeof sample.value;
  try {
    if (method.value === "observed") {
      const selected = selectedObserved();
      observedIndices.value = selected?.indices;
      result = selected;
    } else result = await st.sampleForExploration(props.groupId, settings);
  } catch (e) {
    observedError.value = (e as Error).message;
  }
  if (result) {
    generation.value++;
    generationId.value = crypto.randomUUID();
    sampleName.value =
      (st.activeQuery?.name ?? "Query") + " · " + new Date().toLocaleString();
    sample.value = result;
    generatedOptions.value = settings;
    augmented.value = undefined;
    settingsOpen.value = false;
  }
}
const settingsOpen = ref(true);
watch(
  variables,
  (vs) => {
    for (const v of vs)
      if (!bounds.value[v.id]) bounds.value[v.id] = defaultSamplingBounds(v);
  },
  { immediate: true },
);
async function run() {
  if (method.value === "observed") {
    try {
      const data = selectedObserved();
      if (!data) return;
      const csv = [
        ["Source row", ...data.axes.map(({ label }) => label)],
        ...data.rows.map((row, i) => [data.indices[i] + 1, ...row]),
      ]
        .map((row) => row.map(csvCell).join(","))
        .join("\r\n");
      downloadBytes(
        "pdopt-observed-samples.zip",
        zipSync({
          "samples.csv": strToU8(csv),
          "manifest.json": strToU8(
            JSON.stringify(
              {
                method: "observed",
                seed: seed.value,
                count: count.value,
                supportedMass: observedSource.value?.mass,
                datasetHash: st.dataset?.hash,
                queryId: props.groupId,
                columns: data.axes.map((axis) => ({
                  ...axis,
                  origin: "observed",
                })),
              },
              null,
              2,
            ),
          ),
        }),
        "application/zip",
      );
    } catch (e) {
      observedError.value = (e as Error).message;
    }
    return;
  }
  const r = await st.exportSamples(props.groupId, {
    count: count.value,
    seed: seed.value,
    bounds: bounds.value,
  });
  if (r) downloadBytes("pdopt-bn-samples.zip", r.archive, "application/zip");
}
</script>
<template>
  <details
    :open="settingsOpen"
    @toggle="settingsOpen = ($event.target as HTMLDetailsElement).open"
    class="sample-settings"
  >
    <summary>Sampling settings</summary>
    <p class="tiny">
      Samples use the complete joint posterior, regardless of table filters.
      Numeric values are uniform within finite bin bounds; this assumption is
      not a learned continuous density.
    </p>
    <label class="field"
      >Within each posterior cell
      <select v-model="method">
        <option value="uniform">Draw uniformly within bins</option>
        <option value="observed" :disabled="!observedAvailable">
          Resample observed rows
        </option>
      </select>
    </label>
    <p v-if="!observedAvailable" class="tiny">
      Attach the query’s training CSV to resample observed rows.
    </p>
    <template v-if="method === 'observed'">
      <p role="status">
        {{ ((observedSource?.mass ?? 0) * 100).toFixed(2) }}% of the posterior
        has supporting CSV rows.
      </p>
      <label
        v-if="
          observedSource &&
          observedSource.mass > 0 &&
          observedSource.mass < 1 - 1e-9
        "
        class="check"
      >
        <input v-model="allowPartial" type="checkbox" /> Sample the supported
        subset
      </label>
    </template>
    <label class="field"
      >Sample count<input
        type="number"
        min="1"
        max="100000"
        v-model.number="count" /></label
    ><label class="field"
      >Random seed<input
        type="number"
        min="0"
        max="4294967295"
        v-model.number="seed"
    /></label>
    <fieldset v-for="v in method === 'uniform' ? variables : []" :key="v.id">
      <legend>{{ v.label }} finite sampling bounds</legend>
      <label
        >Minimum<input
          type="number"
          step="any"
          v-model.number="bounds[v.id].min" /></label
      ><label
        >Maximum<input
          type="number"
          step="any"
          v-model.number="bounds[v.id].max"
      /></label>
    </fieldset>
    <button
      class="primary"
      @click="visualise"
      :disabled="
        st.busy || !st.current || count > MAX_VISUAL_SAMPLES || !readyToDraw
      "
    >
      Generate samples
    </button>
    <button
      @click="run"
      :disabled="
        st.busy ||
        !st.current ||
        !readyToDraw ||
        (method === 'observed' && count > MAX_VISUAL_SAMPLES)
      "
    >
      Download samples ZIP
    </button>
    <p class="tiny">
      Up to {{ MAX_VISUAL_SAMPLES.toLocaleString() }} interactive samples or
      100,000 rows in the ZIP. Bounds must retain every positive-probability
      state.
    </p>
  </details>
  <p v-if="observedError" role="alert">{{ observedError }}</p>
  <div v-if="sample" class="study-toolbar">
    <label class="field"
      >Run name<input v-model="sampleName" maxlength="200"
    /></label>
    <button :disabled="!sampleName.trim()" @click="analytics">
      Save and explore in Visual Analytics
    </button>
  </div>
  <SamplePredictions
    v-if="sample && generatedOptions && !observedIndices"
    :key="generation"
    :sample="sample"
    :options="generatedOptions"
    @change="(value) => (augmented = value)"
  />
  <QuerySampleExplore
    v-if="sample"
    :key="`${generation}-${augmented ? 'augmented' : 'sampled'}`"
    v-bind="augmented ?? sample"
  />
  <p v-else class="empty-results">
    Generate samples to explore the query’s distribution.
  </p>
</template>
