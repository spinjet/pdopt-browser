<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";
import { LIMITS, type Dataset } from "./domain";
import {
  sourceName,
  suggestColumnMapping,
  type ColumnMapping,
  type TrainingCoverage,
} from "./dataset-replacement";
import { useProject } from "./store";

const props = defineProps<{ delimiter: string }>();
const st = useProject();
const fileInput = ref<HTMLInputElement>();
const dialog = ref<HTMLDialogElement>();
const candidate = shallowRef<Dataset>();
const base = ref("");
const mapping = ref<ColumnMapping>({});
const review = ref<TrainingCoverage>();
const reviewedKey = ref("");
const localError = ref("");
const key = computed(() => JSON.stringify(mapping.value));
const currentReview = computed(() =>
  reviewedKey.value === key.value ? review.value : undefined,
);
const nodes = computed(() =>
  st.project.variables.filter((v) => sourceName(st.project, v) !== undefined),
);
const added = computed(
  () =>
    candidate.value?.headers.filter(
      (h) => !st.project.dataset?.headers.includes(h),
    ) ?? [],
);
const missing = computed(() =>
  nodes.value.filter((v) => mapping.value[v.id] === null),
);
const label = (id: string) => nodes.value.find((v) => v.id === id)?.label ?? id;
const canReplace = computed(
  () => !!st.project.dataset || !!st.project.variables.length,
);

async function open(dataset: Dataset, stamp: string) {
  candidate.value = dataset;
  base.value = stamp;
  mapping.value = suggestColumnMapping(st.project, dataset);
  review.value = undefined;
  localError.value = "";
  await nextTick();
  if (!dialog.value?.open) dialog.value?.showModal();
  await preview();
}
async function read(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > LIMITS.fileBytes) {
    st.error = "File exceeds 100 MiB.";
    return;
  }
  const stamp = st.replacementStamp();
  try {
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    if (stamp !== st.replacementStamp()) {
      st.error = "The project changed. Choose the replacement CSV again.";
      return;
    }
    const data = await st.parseDataset(csv, file.name, props.delimiter);
    if (!data) return;
    if (stamp !== st.replacementStamp()) {
      st.error = "The project changed. Choose the replacement CSV again.";
      return;
    }
    await open(data, stamp);
  } catch (e) {
    st.error = e instanceof Error ? e.message : String(e);
  }
}
async function preview() {
  if (!candidate.value || st.busy) return;
  const stamp = key.value;
  review.value = undefined;
  localError.value = "";
  const result = await st.previewReplacement(
    candidate.value,
    mapping.value,
    base.value,
  );
  if (result) {
    reviewedKey.value = stamp;
    review.value = result;
  } else if (st.error) {
    localError.value = st.error;
    st.error = "";
  }
}
function apply() {
  if (!candidate.value || !currentReview.value) return;
  if (st.applyReplacement(candidate.value, mapping.value, base.value))
    dialog.value?.close();
  else {
    localError.value = st.error;
    st.error = "";
  }
}
</script>

<template>
  <button v-if="canReplace" :disabled="st.busy" @click="fileInput?.click()">
    Replace CSV
  </button>
  <button
    v-if="st.dataset && st.unmappedVariables.length"
    :disabled="st.busy"
    @click="open(st.dataset!, st.replacementStamp())"
  >
    Map source columns
  </button>
  <input
    ref="fileInput"
    data-testid="replace-csv-file"
    type="file"
    accept=".csv,text/csv"
    hidden
    @change="read"
  />
  <Teleport to="body">
    <dialog
      ref="dialog"
      aria-label="Review CSV replacement"
      class="workspace-dialog csv-replacement"
      @close="candidate = undefined"
    >
      <header class="workspace-dialog-heading">
        <div>
          <h2>Review CSV replacement</h2>
          <p v-if="candidate">
            {{ candidate.name }} ·
            {{ candidate.rows.length.toLocaleString() }} rows
          </p>
        </div>
        <button @click="dialog?.close()">Cancel</button>
      </header>
      <div v-if="candidate" class="csv-replacement-content">
        <p>New columns: {{ added.join(", ") || "None" }}</p>
        <p v-if="missing.length">
          Unmapped nodes: {{ missing.map((v) => v.label).join(", ") }}. Map them
          before training.
        </p>
        <div v-if="nodes.length" class="table-scroll">
          <table>
            <caption>
              Network source mappings
            </caption>
            <thead>
              <tr>
                <th scope="col">Variable</th>
                <th scope="col">Previous source</th>
                <th scope="col">Replacement source</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="v in nodes" :key="v.id">
                <th scope="row">{{ v.label }}</th>
                <td>{{ sourceName(st.project, v) }}</td>
                <td>
                  <select
                    v-model="mapping[v.id]"
                    :aria-label="'Source for ' + v.label"
                    :disabled="st.busy"
                  >
                    <option :value="null">Unmapped</option>
                    <option
                      v-for="(header, i) in candidate.headers"
                      :key="header"
                      :value="i"
                      :disabled="
                        Object.entries(mapping).some(
                          ([id, index]) => id !== v.id && index === i,
                        )
                      "
                    >
                      {{ header }}
                    </option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="currentReview" role="status">
          {{ currentReview.retained }} rows compatible with mapped nodes ·
          {{ currentReview.dropped }} excluded ({{
            currentReview.outOfRange
          }}
          outside bin bounds, {{ currentReview.incompatibleRows }} with
          incompatible values).
        </p>
        <ul v-if="currentReview?.incompatible.length">
          <li
            v-for="issue in currentReview.incompatible"
            :key="issue.variableId"
          >
            {{ label(issue.variableId) }} · {{ issue.count }} incompatible
            observations · {{ issue.examples.join(", ") }}
          </li>
        </ul>
        <p v-if="localError" role="alert">{{ localError }}</p>
        <p v-if="st.busy" role="status">Checking replacement data…</p>
        <div class="result-actions">
          <button v-if="!currentReview" :disabled="st.busy" @click="preview">
            Preview mappings
          </button>
          <button
            class="primary"
            :disabled="st.busy || !currentReview"
            @click="apply"
          >
            Apply replacement
          </button>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>
