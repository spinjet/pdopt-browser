<script setup lang="ts">
import { computed, ref, watch, nextTick, toRef } from "vue";
import { useProject } from "./store";
import {
  inferenceReady,
  queryEvidenceReady,
  stateLabel,
  evidenceLabel,
  resolveEvidence,
  type Project,
} from "./domain";
import { validateQueries, querySize, QUERY_LIMITS } from "./engine";
import { download } from "./files";
import ProbabilityGraph from "./ProbabilityGraph.vue";
import EvidenceControl from "./EvidenceControl.vue";
import QueryResults from "./QueryResults.vue";
import { initialiseStudy } from "./study";
const st = useProject();
const view = defineModel<"graph" | "distribution">("view", {
  required: true,
});
const activeGroupId = toRef(st, "activeGroupId");
watch(
  () => st.project.queryGroups.map((g) => g.id),
  (ids) => {
    if (!ids.includes(activeGroupId.value)) activeGroupId.value = ids[0] || "";
  },
  { immediate: true },
);
const active = toRef(st, "activeQuery");
async function run() {
  const group = active.value;
  if (group && (await st.query(group))) {
    activeGroupId.value = group.id;
    view.value = "distribution";
    st.activeTab = "results";
    await nextTick();
    document.getElementById("results-tab")?.focus();
  }
}
async function runAll() {
  if (await st.runQueries()) {
    if (!st.current)
      activeGroupId.value =
        st.project.queryGroups.find(
          (g) => st.queryStatuses[g.id]?.state === "completed",
        )?.id ?? activeGroupId.value;
    view.value = "distribution";
    st.activeTab = "results";
    await nextTick();
    document.getElementById("results-tab")?.focus();
  }
}
function editQuery() {
  if (
    completedGroup.value &&
    st.project.queryGroups.some((g) => g.id === completedGroup.value?.id)
  )
    activeGroupId.value = completedGroup.value.id;
  st.activeTab = "queries";
  document.getElementById("queries-tab")?.focus();
}
const resultProject = computed(() => ({
  ...(st.resultSnapshot ?? st.project),
  variables: st.current
    ? st.project.variables
    : (st.resultSnapshot ?? st.project).variables,
  heatmapPalette: st.project.heatmapPalette,
  probabilityDecimalPlaces: st.project.probabilityDecimalPlaces,
}));
const queryError = computed(() => {
  try {
    inferenceReady(st.project);
    if (!active.value) return "Add a query to choose targets and evidence.";
    queryEvidenceReady(active.value);
    resolveEvidence({ ...st.project, evidence: active.value.evidence ?? {} });
    validateQueries(st.project.variables, [active.value]);
    return "";
  } catch (e) {
    return (e as Error).message;
  }
});
const completedGroup = computed(() => {
  const group = st.resultSnapshot?.queryGroups[0];
  return group && { ...group, name: active.value?.name ?? group.name };
});
const result = computed(
  () => completedGroup.value && st.results?.groups[completedGroup.value.id],
);
function evidenceTerms(project: Project, evidence: Project["evidence"]) {
  return Object.entries(evidence)
    .map(([id, assignment]) => {
      const variable = project.variables.find((v) => v.id === id)!;
      return typeof assignment === "number"
        ? `${variable.label} = ${stateLabel(variable, assignment)}`
        : evidenceLabel(variable, assignment);
    })
    .join(", ");
}
function probabilityNotation(
  project: Project,
  ids: string[],
  evidence = project.evidence,
) {
  const targets = ids
    .map((id) => project.variables.find((v) => v.id === id)?.label)
    .join(", ");
  const terms = evidenceTerms(project, evidence);
  return terms ? `P ( ${targets} | ${terms} )` : `P ( ${targets} )`;
}
async function startStudy(reuse = false) {
  if (!st.current || !result.value || !completedGroup.value) return;
  if (
    st.project.study &&
    !reuse &&
    !confirm("Replace the existing study with this query?")
  )
    return;
  try {
    const project = resultProject.value;
    const previous = st.project.study;
    const next = initialiseStudy(
      project,
      result.value,
      completedGroup.value.id,
      probabilityNotation(resultProject.value, result.value.targetIds),
      st.revisions.model,
      st.project.dataset?.hash,
    );
    if (reuse && previous) {
      const variableEncoding = (snapshot: Project) =>
        JSON.stringify(
          snapshot.variables.map(
            ({ id, columnId, representation, states, binning }) => [
              id,
              columnId,
              representation,
              states,
              binning,
            ],
          ),
        );
      if (
        previous.sourceHash !== next.sourceHash ||
        variableEncoding(previous.snapshot as Project) !==
          variableEncoding(next.snapshot as Project)
      )
        throw new Error(
          "The current study and query must use the same dataset and variable encodings.",
        );
      next.nodes = JSON.parse(JSON.stringify(previous.nodes));
      next.constraints = JSON.parse(JSON.stringify(previous.constraints ?? []));
      next.validationSeed = previous.validationSeed;
      next.designIdColumn = previous.designIdColumn;
      next.coverage = previous.coverage;
    }
    st.project.study = next;
    st.touch("display");
    st.activeTab = "study";
    await nextTick();
    document.getElementById("study-tab")?.focus();
  } catch (error) {
    st.error = (error as Error).message;
  }
}
function target(id: string, checked: boolean) {
  if (!active.value) return;
  active.value.targetIds = checked
    ? [...active.value.targetIds, id]
    : active.value.targetIds.filter((x) => x !== id);
  st.touch("query");
}
function moveTarget(index: number, direction: number) {
  const group = active.value;
  if (!group) return;
  const other = index + direction;
  if (other < 0 || other >= group.targetIds.length) return;
  [group.targetIds[index], group.targetIds[other]] = [
    group.targetIds[other],
    group.targetIds[index],
  ];
  st.touch("query");
}
function renameGroup(value: string) {
  if (!active.value) return;
  if (!value.trim()) {
    st.error = "Query name cannot be blank.";
    return;
  }
  active.value.name = value.trim().slice(0, 100);
  st.touch("display");
  st.error = "";
}
async function addGroup(duplicate = false) {
  const id = st.addGroup(duplicate ? active.value : undefined);
  if (id) {
    activeGroupId.value = id;
    await nextTick();
    document.getElementById(`query-tab-${id}`)?.focus();
  }
}
function queryTabKeys(e: KeyboardEvent) {
  const groups = st.project.queryGroups;
  if (!groups.length) return;
  let i = groups.findIndex((g) => g.id === activeGroupId.value);
  if (e.key === "ArrowRight") i = (i + 1) % groups.length;
  else if (e.key === "ArrowLeft") i = (i + groups.length - 1) % groups.length;
  else if (e.key === "Home") i = 0;
  else if (e.key === "End") i = groups.length - 1;
  else return;
  e.preventDefault();
  activeGroupId.value = groups[i].id;
  document.getElementById(`query-tab-${groups[i].id}`)?.focus();
}
function exportGroup() {
  if (!st.current || !result.value || !completedGroup.value) return;
  const project = resultProject.value,
    joint = result.value;
  const variables = joint.targetIds.map((id) =>
    project.variables.find((v) => v.id === id)!,
  );
  const provenance = {
    projectId: project.id,
    revisions: { ...st.revisions },
    group: {
      id: completedGroup.value.id,
      name: completedGroup.value.name,
      targetIds: completedGroup.value.targetIds,
    },
    evidence: Object.entries(project.evidence).map(([id, k]) => {
      const v = project.variables.find((v) => v.id === id)!;
      return { variableId: id, assignment: k, label: evidenceLabel(v, k) };
    }),
    engine: "jsagrum@0.1.3",
    method: "exact joint via conditional inference",
    datasetHash: project.dataset?.hash,
    training: project.cpts.map((c) => ({
      variableId: c.variableId,
      origin: c.origin,
      alphaPerCell: c.alphaPerCell,
      trainedAt: c.trainedAt,
    })),
    variables: variables.map((v) => ({
      id: v.id,
      label: v.label,
      states: v.states.map((sourceValue, index) => ({
        stateId: index,
        sourceValue,
        label: stateLabel(v, index),
      })),
      binning: v.binning,
    })),
  };
  download(
    "pdopt-bn-query.json",
    JSON.stringify({ provenance, ...joint }, null, 2),
  );
}
</script>
<template>
  <main
    id="queries-panel"
    class="query-workspace"
    role="tabpanel"
    aria-labelledby="queries-tab"
    v-show="st.activeTab === 'queries'"
  >
    <header class="workspace-heading">
      <h1>Queries</h1>
      <button
        @click="addGroup()"
        :disabled="
          st.project.queryGroups.length >= QUERY_LIMITS.groups ||
          !st.project.variables.length
        "
      >
        Add query
      </button>
    </header>
    <div
      class="query-tabs"
      role="tablist"
      aria-label="Query views"
      @keydown="queryTabKeys"
    >
      <button
        v-for="g in st.project.queryGroups"
        :key="g.id"
        :id="`query-tab-${g.id}`"
        role="tab"
        :aria-selected="activeGroupId === g.id"
        :tabindex="activeGroupId === g.id ? 0 : -1"
        aria-controls="query-configuration"
        @click="activeGroupId = g.id"
      >
        {{ g.name }}
      </button>
    </div>

    <section class="query-controls" aria-label="Query settings">
      <fieldset v-if="active" :key="active.id">
        <legend>Query evidence</legend>
        <div
          v-if="Object.keys(active?.evidenceReview ?? {}).length"
          class="evidence-review"
        >
          <p>
            Review evidence affected by changed states. Set new evidence below
            or remove the previous condition.
          </p>
          <ul>
            <li v-for="(previous, id) in active?.evidenceReview" :key="id">
              {{ previous }}
              <button @click="st.setEvidence(String(id), undefined)">
                Remove previous condition
              </button>
            </li>
          </ul>
        </div>
        <div class="evidence-list">
          <EvidenceControl
            v-for="v in st.project.variables"
            :key="v.id"
            :variable="v"
          />
        </div>
        <button @click="st.clearEvidence()">Clear evidence</button>
      </fieldset>
      <fieldset
        id="query-configuration"
        :aria-labelledby="active ? `query-tab-${active.id}` : undefined"
      >
        <legend>Query configuration</legend>
        <template v-if="active"
          ><label class="field"
            >Query name<input
              :key="active.id"
              :value="active.name"
              maxlength="100"
              @change="renameGroup(($event.target as HTMLInputElement).value)"
          /></label>
          <fieldset class="target-selector">
            <legend>Targets for active query</legend>
            <label v-for="v in st.project.variables" :key="v.id" class="check"
              ><input
                type="checkbox"
                :checked="active.targetIds.includes(v.id)"
                @change="
                  target(v.id, ($event.target as HTMLInputElement).checked)
                "
              />{{ v.label }}</label
            >
          </fieldset>
          <ol class="target-order">
            <li v-for="(id, i) in active.targetIds" :key="id">
              {{ st.project.variables.find((v) => v.id === id)?.label
              }}<button
                :aria-label="`Move target ${i + 1} up`"
                @click="moveTarget(i, -1)"
                :disabled="i === 0"
              >
                ↑</button
              ><button
                :aria-label="`Move target ${i + 1} down`"
                @click="moveTarget(i, 1)"
                :disabled="i === active.targetIds.length - 1"
              >
                ↓
              </button>
            </li>
          </ol>
          <p class="tiny">
            {{ querySize(st.project.variables, active).toLocaleString() }}
            combinations in this query
          </p>
          <button
            :disabled="st.project.queryGroups.length >= QUERY_LIMITS.groups"
            @click="addGroup(true)"
          >
            Duplicate query
          </button>
          <button class="danger" @click="st.removeGroup(active.id)">
            Remove query
          </button></template
        >
        <p class="tiny muted">
          Limits: {{ QUERY_LIMITS.perGroup.toLocaleString() }} per group,
          {{ QUERY_LIMITS.groups }} groups.
        </p>
      </fieldset>
    </section>
    <div class="workspace-heading query-run">
      <div>
        <strong>{{ active?.name || "Choose a query" }}</strong>
        <p v-if="active?.targetIds.length" class="query-notation">
          {{
            probabilityNotation(
              st.project,
              active.targetIds,
              active.evidence ?? {},
            )
          }}
        </p>
        <p v-else>
          Evidence:
          {{
            evidenceTerms(st.project, active?.evidence ?? {}) || "None (prior)"
          }}
        </p>
        <p v-if="queryError" class="query-blocker">{{ queryError }}</p>
      </div>
      <div class="result-actions">
        <button
          class="primary"
          @click="run"
          :disabled="st.busy || st.batchRunning || !!queryError"
        >
          Run selected query
        </button>
        <button
          @click="runAll"
          :disabled="
            st.busy || st.batchRunning || !st.project.queryGroups.length
          "
        >
          Run all queries
        </button>
      </div>
    </div>
    <ul
      v-if="Object.keys(st.queryStatuses).length"
      class="query-statuses"
      aria-live="polite"
    >
      <li
        v-for="g in st.project.queryGroups.filter(
          (group) => st.queryStatuses[group.id],
        )"
        :key="g.id"
      >
        {{ g.name }} · {{ st.queryStatuses[g.id].state }}
        <span v-if="st.queryStatuses[g.id].message">
          · {{ st.queryStatuses[g.id].message }}</span
        >
      </li>
    </ul>
  </main>
  <main
    id="results-panel"
    class="results-workspace"
    role="tabpanel"
    aria-labelledby="results-tab"
    v-show="st.activeTab === 'results'"
  >
    <header class="workspace-heading results-heading">
      <div>
        <div class="view-switch" role="group" aria-label="Results view">
          <label class="result-inline query-select"
            >Query
            <select
              v-model="activeGroupId"
              :disabled="!st.project.queryGroups.length"
            >
              <option
                v-for="g in st.project.queryGroups"
                :key="g.id"
                :value="g.id"
              >
                {{ g.name }}
              </option>
            </select>
          </label>
          <button :aria-pressed="view === 'graph'" @click="view = 'graph'">
            Network graph
          </button>
          <button
            :aria-pressed="view === 'distribution'"
            @click="view = 'distribution'"
          >
            Query results
          </button>
          <button v-if="st.current" @click="st.activeTab = 'sampling'">
            Sample distribution
          </button>
        </div>
        <template v-if="result && completedGroup">
          <p class="query-notation">
            {{ probabilityNotation(resultProject, result.targetIds) }}
          </p>
        </template>
        <p v-else-if="st.results">
          Evidence:
          {{
            evidenceTerms(resultProject, resultProject.evidence) ||
            "None (prior)"
          }}
        </p>
      </div>
      <div class="results-heading-actions">
        <button
          v-if="result"
          class="primary"
          :disabled="!st.current || st.busy"
          @click="startStudy()"
        >
          Start study from this query
        </button>
        <button
          v-if="result && st.project.study"
          :disabled="!st.current || st.busy"
          @click="startStudy(true)"
        >
          Use query with existing study
        </button>
        <button @click="editQuery">Edit query</button>
      </div>
    </header>

    <ProbabilityGraph
      :visible="st.activeTab === 'results' && view === 'graph'"
      v-show="view === 'graph'"
    />
    <section
      v-show="view === 'distribution'"
      class="results-content"
      aria-label="Query results"
    >
      <template v-if="result && completedGroup">
        <div class="results-toolbar">
          <span v-if="st.current" class="tiny muted">Current results</span>
          <details class="result-exports">
            <summary>Export results</summary>
            <div class="result-actions">
              <button @click="exportGroup" :disabled="!st.current">
                Export JSON
              </button>
            </div>
          </details>
        </div>
        <QueryResults
          :key="completedGroup.id"
          :project="resultProject"
          :result="result"
          :format-caption="
            (ids, includeEvidence = true) =>
              probabilityNotation(
                resultProject,
                ids,
                includeEvidence ? resultProject.evidence : {},
              )
          "
          :current="st.current"
          @palette="
            (value) => {
              st.project.heatmapPalette = value;
              st.touch('display');
            }
          "
          @digits="
            (value) => {
              st.project.probabilityDecimalPlaces = value;
              st.touch('display');
            }
          "
        />
      </template>
      <p v-else class="empty-results">Run a query to see its results here.</p>
    </section>
  </main>
</template>
