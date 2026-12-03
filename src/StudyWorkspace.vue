<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from "vue";
import { surrogateClient as client } from "./surrogate-client";
import { savedStudyRunSchema, type Study } from "./domain";
import StudyScatter from "./StudyScatter.vue";
import { useProject } from "./store";
import {
  checkStudy,
  initialiseStudy,
  retainedDomainFraction,
  STUDY_BUDGET,
  type StudyRun,
  type Validation,
} from "./study";
import StudySetup from "./StudySetup.vue";
import StudyExplore from "./StudyExplore.vue";
import UncertaintyStudy from "./UncertaintyStudy.vue";
import StudyValidationReportPanel from "./StudyValidationReport.vue";
import type { StudyValidationReport } from "./study-model";

const st = useProject();
const study = computed(() => st.project.study);
const view = defineModel<"setup" | "run" | "explore" | "uncertainty">("view", {
  required: true,
});
const views = [
  { id: "setup", label: "Setup" },
  { id: "run", label: "Run" },
  { id: "explore", label: "Explore" },
  { id: "uncertainty", label: "Uncertainty and sensitivity" },
] as const;
const task = ref<"counts" | "diagnostic" | "fit" | "search">();
const error = ref("");
const counts = ref<number[]>();
const diagnostic = ref<(number | null)[]>();
const estimate = ref<Validation[]>();
const report = shallowRef<StudyValidationReport>();
const runs = shallowRef<StudyRun[]>([]);
const selectedDomain = ref(0);
const archiveId = ref("");
const fittedRevision = ref("");
const inspectedStudy = shallowRef<Study>();
const comparisonAxes = computed(() =>
  (inspectedStudy.value?.snapshot.variables ?? [])
    .filter((variable) => inspectedStudy.value?.nodes[variable.id].objective)
    .map(({ id, label }) => ({ id, label })),
);
const comparisonPoints = computed(() =>
  runs.value.flatMap((result) =>
    result.designs
      .filter((row) => row.predicted.pareto)
      .map((row) => ({
        id: result.domain + "-" + row.id,
        values: row.predicted.outputs,
        observed: result.domain === "full",
        pareto: true,
      })),
  ),
);
function bestObjective(result: StudyRun, id: string) {
  const direction = inspectedStudy.value?.nodes[id]?.objective;
  let best: number | undefined;
  for (const row of result.designs) {
    const value = row.predicted.outputs[id];
    if (
      row.predicted.feasible &&
      typeof value === "number" &&
      (best === undefined ||
        (direction === "min" ? value < best : value > best))
    )
      best = value;
  }
  return best === undefined ? "Unavailable" : Number(best.toPrecision(6));
}
function loadArchive(id: string) {
  const archive = st.project.studyArchives?.find((entry) => entry.id === id);
  if (!archive) return;
  archiveId.value = id;
  inspectedStudy.value = archive.problem;
  runs.value = archive.runs.map((entry) => ({ ...entry, validation: [] }));
  selectedDomain.value = 0;
  runNumber.value++;
  view.value = "explore";
}
const run = computed(() => runs.value[selectedDomain.value]);
const domain = ref<"full" | "reduced" | "paired">("reduced");
const budget = ref(512);
const searchSeed = ref(11593);

function newStudy() {
  if (!st.dataset || !st.project.variables.length) return;
  if (
    study.value &&
    !confirm("Replace the current study setup? Saved runs stay available.")
  )
    return;
  st.project.study = initialiseStudy(
    st.project,
    { targetIds: [], shape: [], posterior: [1] },
    "",
    "Full design domain",
    st.revisions.model,
    st.dataset.hash,
  );
  st.touch("display");
}
const runNumber = ref(0);
const current = ref(0),
  total = ref(0),
  evaluated = ref(0),
  feasible = ref(0);
const fitKey = ref("");
const validationDetail = ref("");
const stale = ref(false);
const searchSummary = ref<StudyRun["summary"]>();
const key = computed(() =>
  study.value
    ? JSON.stringify([
        study.value.id,
        study.value.coverage,
        study.value.nodes,
        study.value.constraints,
        study.value.validationSeed,
        study.value.designIdColumn,
        st.dataset?.hash,
      ])
    : "",
);
const sameDataset = computed(
  () => !!st.dataset && st.dataset.hash === study.value?.sourceHash,
);
const blocked = computed(() => {
  if (!study.value) return "";
  try {
    checkStudy(study.value, st.dataset);
    return "";
  } catch (error) {
    return (error as Error).message;
  }
});
function resetProgress() {
  current.value = total.value = evaluated.value = feasible.value = 0;
}
watch(
  () => study.value?.id,
  () => {
    if (task.value) client.cancel();
    task.value = undefined;
    counts.value = undefined;
    stale.value = false;
    domain.value = study.value?.groupId ? "reduced" : "full";
    view.value = "setup";
    error.value = "";
  },
);
watch(
  () => st.dataset?.hash,
  () => {
    counts.value = undefined;
  },
);
watch(key, () => {
  if (task.value) client.cancel();
  fitKey.value = "";
  if (run.value) stale.value = true;
  estimate.value = undefined;
  report.value = undefined;
  searchSummary.value = undefined;
  validationDetail.value = "";
  diagnostic.value = undefined;
  runs.value = [];
  resetProgress();
  if (view.value === "explore") view.value = "setup";
});
onBeforeUnmount(() => {
  if (task.value) client.cancel();
});

async function request<T>(
  op: NonNullable<typeof task.value>,
  extra: Record<string, unknown> = {},
) {
  if (task.value || !study.value) return;
  task.value = op;
  error.value = "";
  const stamp = key.value;
  try {
    const value = await client.request(
      op,
      {
        study: JSON.parse(JSON.stringify(study.value)),
        key: stamp,
        ...extra,
      },
      {
        timeout: 120000,
        onProgress(update) {
          if (stamp !== key.value) return;
          const p = update as Partial<{
            current: number;
            regions: number;
            total: number;
            evaluated: number;
            feasible: number;
          }>;
          current.value = p.regions ?? p.current ?? 0;
          total.value = p.total ?? 0;
          evaluated.value = p.evaluated ?? 0;
          feasible.value = p.feasible ?? 0;
        },
      },
    );
    if (stamp === key.value) return value as T;
  } catch (e) {
    if (stamp === key.value)
      error.value = e instanceof Error ? e.message : String(e);
    if (
      (e as { code?: string }).code === "CANCELLED" ||
      ["RESOURCE_LIMIT", "ENGINE_FAILURE"].includes(
        (e as { code?: string }).code ?? "",
      )
    )
      fitKey.value = "";
  } finally {
    task.value = undefined;
  }
}
async function count() {
  if (counts.value || !sameDataset.value) return;
  counts.value = await request<number[]>("counts", {
    dataset: toRaw(st.dataset),
  });
}
async function diagnose() {
  const values = await request<(number | null)[]>("diagnostic", {
    engineUrl: new URL(
      import.meta.env.BASE_URL + "vendor/jsagrum/dist/index.js",
      location.origin,
    ).href,
  });
  if (values) diagnostic.value = values;
}
async function fit() {
  if (blocked.value || !st.dataset) return;
  view.value = "run";
  fitKey.value = "";
  estimate.value = undefined;
  resetProgress();
  const values = await request<{
    report: StudyValidationReport;
    revision: string;
  }>("fit", {
    dataset: toRaw(st.dataset),
  });
  if (values) {
    report.value = values.report;
    estimate.value = values.report.validation;
    fitKey.value = key.value;
    fittedRevision.value = values.revision;
  }
}
async function search() {
  if (key.value !== fitKey.value || blocked.value || !study.value) return;
  resetProgress();
  const result = await request<StudyRun[]>("search", {
    domain: domain.value,
    budget: budget.value,
    seed: searchSeed.value,
  });
  if (result) {
    const snapshot = JSON.parse(JSON.stringify(study.value)) as Study;
    inspectedStudy.value = snapshot;
    runs.value = result;
    const archives = (st.project.studyArchives ??= []);
    if (archives.length < 100) {
      const id = crypto.randomUUID();
      archives.push({
        version: 1,
        id,
        created: new Date().toISOString(),
        problem: snapshot,
        modelRevision: fittedRevision.value,
        runs: result.map((entry) => savedStudyRunSchema.parse(entry)),
      });
      archiveId.value = id;
      st.touch("display");
    }
    selectedDomain.value = 0;
    stale.value = false;
    searchSummary.value = result[0].summary;
    runNumber.value++;
    view.value = "explore";
  }
}
function editQuery() {
  st.activeTab = "queries";
  document.getElementById("queries-tab")?.focus();
}
function name(id: string) {
  return study.value?.snapshot.variables.find((v) => v.id === id)?.label ?? id;
}
function percentOfRange(ratio: number | null) {
  return ratio === null
    ? "Unavailable"
    : (ratio * 100).toLocaleString(undefined, {
        maximumSignificantDigits: 3,
      }) + "%";
}
</script>

<template>
  <main
    id="study-panel"
    v-show="st.activeTab === 'study'"
    role="tabpanel"
    aria-labelledby="study-tab"
    class="study-workspace"
  >
    <header class="study-header">
      <div>
        <h2>Design study</h2>
        <p v-if="study" class="query-notation">{{ study.notation }}</p>
        <label v-if="st.project.studyArchives?.length && study" class="field">
          Saved runs
          <select
            :value="archiveId"
            :disabled="!!task"
            @change="loadArchive(($event.target as HTMLSelectElement).value)"
          >
            <option value="" disabled>Select a run</option>
            <option
              v-for="entry in st.project.studyArchives"
              :key="entry.id"
              :value="entry.id"
            >
              {{ new Date(entry.created).toLocaleString() }} ·
              {{
                entry.runs.length === 2 ? "Paired search" : entry.runs[0].domain
              }}
            </option>
          </select>
        </label>
        <p v-if="study?.groupId" class="tiny muted">
          Query snapshot · model revision {{ study.modelRevision }}
        </p>
      </div>
      <button
        @click="newStudy"
        :disabled="
          !!task || st.busy || !st.dataset || !st.project.variables.length
        "
      >
        New study
      </button>
      <button @click="editQuery">
        {{ study ? "Edit query" : "Go to Queries" }}
      </button>
    </header>
    <p v-if="!study" class="study-empty">
      Use New study with the attached dataset and network variables, or run a
      design-space query and choose
      <strong>Start study from this query</strong> in Results.
    </p>
    <template v-else>
      <p v-if="stale" role="status" class="tiny muted">
        Study settings changed. Refit and search to see a current front.
      </p>
      <div
        class="view-switch study-views"
        role="group"
        aria-label="Study stage"
      >
        <button
          v-for="item in views"
          :key="item.id"
          :aria-pressed="view === item.id"
          :disabled="item.id === 'explore' && !run"
          @click="view = item.id"
        >
          {{ item.label }}
        </button>
      </div>
      <div v-if="error" class="banner error" role="alert">
        {{ error }}
        <button aria-label="Dismiss study error" @click="error = ''">×</button>
      </div>
      <div v-if="task" class="study-progress" role="status">
        <span v-if="task === 'fit'"
          >Fitting surrogates · {{ current
          }}{{ total ? " / " + total : "" }}</span
        >
        <span v-else-if="task === 'search'"
          >Searching regions · {{ current }}{{ total ? " / " + total : "" }} ·
          {{ evaluated }} evaluated · {{ feasible }} predicted feasible</span
        >
        <span v-else-if="task === 'diagnostic'"
          >Evaluating joint requirement probability…</span
        >
        <span v-else>Counting observed rows…</span>
        <progress :value="total ? current : undefined" :max="total || 1" />
        <button @click="client.cancel()">Cancel study computation</button>
      </div>
      <StudySetup
        v-if="view === 'setup'"
        :key="study.id"
        :study="study"
        :busy="!!task"
        :blocked="blocked"
        :counts="counts"
        :diagnostic="diagnostic"
        @counts="count"
        @diagnostic="diagnose"
        @next="fit"
      />
      <section v-else-if="view === 'run'" class="study-run">
        <div class="study-toolbar">
          <label class="field"
            >Search domain
            <select v-model="domain" :disabled="!!task">
              <option value="full">Full domain</option>
              <option v-if="study.groupId" value="reduced">
                Query-reduced domain
              </option>
              <option v-if="study.groupId" value="paired">Compare both</option>
            </select>
          </label>
          <label class="field"
            >Evaluation budget per run
            <input
              type="number"
              min="1"
              :max="STUDY_BUDGET"
              v-model.number="budget"
              :disabled="!!task"
            />
          </label>
          <label class="field"
            >Search seed
            <input
              type="number"
              min="0"
              max="4294967295"
              v-model.number="searchSeed"
              :disabled="!!task"
            />
          </label>
          <span v-if="domain === 'paired'"
            >Total budget {{ 2 * budget }} evaluations</span
          >
        </div>
        <p v-if="study.groupId && domain !== 'full'">
          Retained share of design domain
          {{ (retainedDomainFraction(study) * 100).toFixed(2) }}% (interval
          widths and equally weighted categories).
        </p>
        <div class="study-toolbar">
          <h3>Surrogate validation</h3>
          <button :disabled="!!task || !!blocked" @click="fit">
            {{ estimate ? "Refit surrogates" : "Fit surrogates" }}
          </button>
          <button
            class="primary"
            :disabled="!!task || !!blocked || key !== fitKey"
            @click="search"
          >
            {{
              domain === "reduced"
                ? "Search retained regions"
                : domain === "paired"
                  ? "Run both searches"
                  : "Search full domain"
            }}
          </button>
        </div>
        <p v-if="blocked" class="field-error">{{ blocked }}</p>
        <p v-else-if="!estimate">
          Fit a model for each objective or constraint and review its held-out
          performance before searching.
        </p>
        <p v-if="searchSummary" role="status">
          Search results · {{ searchSummary.feasible }} feasible ·
          {{ searchSummary.violated }} violated ·
          {{ searchSummary.unevaluable }} unevaluable
        </p>
        <template v-if="estimate">
          <StudyValidationReportPanel
            v-if="report"
            :study="study"
            :report="report"
          />
          <p class="tiny muted">
            Models share one holdout. Relative errors use the observed range of
            the scored held-out response. For a chain, predictions start from
            recorded design inputs and operating conditions and use predicted
            intermediates.
          </p>
          <div class="study-table study-validation">
            <table>
              <thead>
                <tr>
                  <th>Response</th>
                  <th>Predictors</th>
                  <th>Held-out score</th>
                  <th>Fitted rows</th>
                  <th>Missed violations</th>
                </tr>
              </thead>
              <tbody v-for="row in estimate" :key="row.id">
                <tr>
                  <th scope="row">
                    <button
                      :aria-expanded="validationDetail === row.id"
                      @click="
                        validationDetail =
                          validationDetail === row.id ? '' : row.id
                      "
                    >
                      {{ name(row.id) }}
                    </button>
                  </th>
                  <td>
                    {{ row.predictors.map(name).join(", ") }}
                    <div class="tiny muted">
                      {{
                        row.structure === "parents" ? "Graph parents" : "Direct"
                      }}
                      · {{ row.estimator }}
                    </div>
                  </td>
                  <td>
                    {{ row.metric }}
                    {{
                      !row.holdout
                        ? "Unavailable"
                        : row.metric === "Accuracy"
                          ? (row.value * 100).toFixed(1) + "%"
                          : Number(row.value.toPrecision(4))
                    }}
                    <div v-if="row.numericError" class="tiny muted">
                      Relative MAE
                      {{ percentOfRange(row.numericError.meanRelative) }}
                    </div>
                  </td>
                  <td>{{ row.fittedRows.toLocaleString() }}</td>
                  <td>
                    {{
                      row.violations || row.near
                        ? row.missed + " of " + row.violations
                        : "—"
                    }}
                  </td>
                </tr>
                <tr v-if="validationDetail === row.id">
                  <td colspan="5">
                    <dl>
                      <dt>Complete / excluded rows</dt>
                      <dd>{{ row.rows }} / {{ row.dropped }}</dd>
                      <dt>Held-out rows</dt>
                      <dd>{{ row.holdout }}</dd>
                      <template v-if="row.numericError">
                        <dt>Observed held-out range</dt>
                        <dd>
                          {{
                            Number(row.numericError.minObserved.toPrecision(4))
                          }}
                          to
                          {{
                            Number(row.numericError.maxObserved.toPrecision(4))
                          }}
                        </dd>
                        <dt>Largest absolute error (% of range)</dt>
                        <dd>
                          {{ row.numericError.maxAbsolute?.toPrecision(4) }} ·
                          {{ percentOfRange(row.numericError.maxRelative) }}
                        </dd>
                        <dd
                          v-if="
                            row.numericError.minObserved ===
                            row.numericError.maxObserved
                          "
                        >
                          All held-out values are the same, so the relative
                          errors are undefined.
                        </dd>
                      </template>
                      <template v-if="row.confusion">
                        <dt>Confusion matrix (observed → predicted)</dt>
                        <dd
                          v-for="(labels, i) in row.confusion.counts"
                          :key="i"
                        >
                          {{ row.confusion.labels[i] }} →
                          {{
                            labels
                              .map(
                                (n, j) => row.confusion!.labels[j] + ": " + n,
                              )
                              .join(", ")
                          }}
                        </dd>
                      </template>
                      <template v-if="row.intervalCoverage">
                        <dt>Observed coverage of nominal 95% intervals</dt>
                        <dd>
                          {{ row.intervalCoverage.covered }} /
                          {{ row.intervalCoverage.total }}
                        </dd>
                      </template>
                      <template v-if="row.violations || row.near">
                        <dt>Near the limit</dt>
                        <dd>
                          {{ row.nearMissed }} missed across
                          {{ row.near }} held-out rows near the limit
                        </dd>
                      </template>
                    </dl>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
      <section
        v-if="view === 'explore' && runs.length > 1"
        class="study-toolbar"
      >
        <label class="field"
          >Inspect search run
          <select v-model.number="selectedDomain">
            <option v-for="(result, index) in runs" :key="index" :value="index">
              {{
                result.domain === "full"
                  ? "Full domain"
                  : "Query-reduced domain"
              }}
            </option>
          </select>
        </label>
        <p v-for="result in runs" :key="result.domain">
          {{
            result.domain === "full" ? "Full domain" : "Query-reduced domain"
          }}
          · {{ result.summary?.feasible }} of
          {{ result.designs.length }} feasible ({{
            result.designs.length
              ? (
                  (100 * (result.summary?.feasible ?? 0)) /
                  result.designs.length
                ).toFixed(1)
              : 0
          }}%)
          <span v-for="axis in comparisonAxes" :key="axis.id">
            · Best {{ axis.label }} {{ bestObjective(result, axis.id) }}</span
          >
          <span v-if="result.domain === 'full'">
            ·
            {{
              result.designs.filter(
                (row) => row.outsideRetained && row.predicted.feasible,
              ).length
            }}
            feasible outside retained cells
          </span>
        </p>
      </section>
      <section
        v-if="view === 'explore' && runs.length > 1 && comparisonAxes.length"
        class="paired-front"
      >
        <h3>Compare Pareto fronts</h3>
        <p>
          Slate points show the full domain. Teal points show the query-reduced
          domain.
        </p>
        <StudyScatter
          label="Paired Pareto fronts"
          :axes="comparisonAxes"
          :points="comparisonPoints"
          :selected="new Set()"
          :highlight="false"
          :default-x="comparisonAxes[0].id"
          :default-y="comparisonAxes.at(-1)!.id"
        />
      </section>
      <button
        v-if="view === 'explore' && run?.domain && archiveId"
        @click="st.exploreAnalytics(archiveId + '-' + run.domain)"
      >
        Explore in Visual Analytics
      </button>
      <StudyExplore
        v-if="run && inspectedStudy"
        v-show="view === 'explore'"
        :key="runNumber + '-' + selectedDomain"
        :study="inspectedStudy"
        :run="run"
        :dataset="
          st.dataset?.hash === inspectedStudy.sourceHash
            ? st.dataset
            : undefined
        "
      />
      <UncertaintyStudy
        v-if="view === 'uncertainty'"
        :key="study.id"
        :study="study"
      />
    </template>
  </main>
</template>
