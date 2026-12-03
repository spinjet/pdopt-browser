<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from "vue";
import { useProject } from "./store";
import { surrogateClient } from "./surrogate-client";
import type { StudyDesign } from "./study";
import type { AnalyticsTable } from "./domain";
import { csvCell, download } from "./files";
import { zipSync, strToU8 } from "fflate";
import { downloadBytes } from "./files";
const st = useProject();
const count = ref(20);
const seed = ref(42);
const domain = ref<"full" | "reduced">("full");
const busy = ref(false);
const error = ref("");
const output = shallowRef<AnalyticsTable>();
const pool = ref(0);
const requested = ref(0);
const valid = computed(
  () => st.dataset && st.dataset.hash === st.project.study?.sourceHash,
);
async function generate() {
  if (!valid.value || busy.value || !st.project.study) return;
  const study = JSON.parse(JSON.stringify(st.project.study)) as NonNullable<
    typeof st.project.study
  >;
  const dataset = st.dataset!;
  const settings = {
    count: count.value,
    seed: seed.value,
    domain: domain.value,
  };
  const id = crypto.randomUUID();
  busy.value = true;
  error.value = "";
  try {
    const result = (await surrogateClient.request(
      "shortlist",
      { study, dataset: JSON.parse(JSON.stringify(dataset)), ...settings },
      { timeout: 120000 },
    )) as {
      designs: (StudyDesign & { nearestObserved: number })[];
      pool: number;
    };
    if (
      st.project.id !== study.snapshot.id ||
      st.dataset?.hash !== dataset.hash
    )
      return;
    pool.value = result.pool;
    requested.value = settings.count;
    const ids = new Set(
      result.designs.flatMap((row) => Object.keys(row.predicted.outputs)),
    );
    const margins = new Set(
      result.designs.flatMap((row) => Object.keys(row.predicted.margins)),
    );
    output.value = {
      id,
      name: "Simulation shortlist · " + new Date().toLocaleString(),
      seed: settings.seed,
      datasetHash: dataset.hash,
      provenance:
        settings.domain + " design domain · surrogate-predicted feasibility",
      axes: [
        ...study.snapshot.variables
          .filter(
            (v) =>
              study.nodes[v.id].role === "input" ||
              study.nodes[v.id].role === "fixed" ||
              ids.has(v.id),
          )
          .map((v) => ({
            id: v.id,
            label: v.label,
            categories:
              v.representation === "categorical" ? v.states : undefined,
            origin:
              study.nodes[v.id].role === "fixed"
                ? ("fixed" as const)
                : ids.has(v.id)
                  ? ("predicted" as const)
                  : ("sampled" as const),
          })),
        ...[...margins].map((item, index) => ({
          id: "margin-" + item,
          label: "Constraint " + (index + 1) + " margin",
          origin: "derived" as const,
        })),
        {
          id: "distance",
          label: "Nearest observed design distance",
          origin: "derived",
        },
      ],
      rows: result.designs.map((row, index) => ({
        id: id + "-" + (index + 1),
        values: {
          ...row.inputs,
          ...row.predicted.outputs,
          distance: row.nearestObserved,
          ...Object.fromEntries(
            Object.entries(row.predicted.margins).map(([id, value]) => [
              "margin-" + id,
              value,
            ]),
          ),
        },
      })),
    };
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function save() {
  if (!output.value) return;
  try {
    st.saveAnalytics(output.value);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function exportRows() {
  const data = output.value;
  if (!data) return;
  const csv = [
    ["Design ID", ...data.axes.map((axis) => axis.label)],
    ...data.rows.map((row) => [
      row.id,
      ...data.axes.map((axis) => row.values[axis.id] ?? ""),
    ]),
  ]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  downloadBytes(
    "pdopt-simulation-shortlist.zip",
    zipSync({
      "designs.csv": strToU8(csv),
      "manifest.json": strToU8(
        JSON.stringify(
          {
            ...data,
            rows: undefined,
            requested: requested.value,
            selected: data.rows.length,
            candidatePool: pool.value,
          },
          null,
          2,
        ),
      ),
    }),
    "application/zip",
  );
}
onBeforeUnmount(() => {
  if (busy.value) surrogateClient.cancel();
});
</script>
<template>
  <section class="results-workspace">
    <p v-if="!valid">
      Set up an optimisation problem and attach its training CSV to choose
      simulation candidates.
    </p>
    <div class="study-toolbar">
      <label class="field"
        >Candidate domain<select v-model="domain" :disabled="busy">
          <option value="full">Full domain</option>
          <option v-if="st.project.study?.groupId" value="reduced">
            Query-reduced domain
          </option>
        </select></label
      >
      <label class="field"
        >Simulation budget<input
          v-model.number="count"
          type="number"
          min="1"
          max="200"
          :disabled="busy"
      /></label>
      <label class="field"
        >Shortlist seed<input
          v-model.number="seed"
          type="number"
          min="0"
          max="4294967295"
          :disabled="busy"
      /></label>
      <button class="primary" :disabled="!valid || busy" @click="generate">
        Generate simulation shortlist
      </button>
      <button v-if="busy" @click="surrogateClient.cancel()">
        Cancel shortlist
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">Fitting and evaluating candidate designs…</p>
    <template v-if="output">
      <p role="status">
        {{ output.rows.length }} of {{ requested }} requested designs selected
        from {{ pool }} evaluated candidates.
        <span v-if="output.rows.length < requested"
          >Too few unique, predicted-feasible designs remained after excluding
          observed designs.</span
        >
      </p>
      <label class="field"
        >Run name<input v-model="output.name" maxlength="200"
      /></label>
      <button :disabled="!output.rows.length" @click="exportRows">
        Download simulation shortlist
      </button>
      <button
        :disabled="!output.rows.length || !output.name.trim()"
        @click="save"
      >
        Save and explore in Visual Analytics
      </button>
      <div class="study-table">
        <table>
          <thead>
            <tr>
              <th>Design ID</th>
              <th v-for="axis in output.axes" :key="axis.id">
                {{ axis.label }} · {{ axis.origin }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in output.rows" :key="row.id">
              <th scope="row">{{ row.id }}</th>
              <td v-for="axis in output.axes" :key="axis.id">
                {{ row.values[axis.id] }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
