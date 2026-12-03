<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from "vue";
import { useProject } from "./store";
import { constraintLabel } from "./study-constraints";
import { buildStudyPlan, isProvided } from "./study-plan";
import { surrogateClient } from "./surrogate-client";
import type { AnalyticsTable, Study, StudyValue, Variable } from "./domain";
import type { AnalysisSettings, AnalysisResult } from "./study-analysis";
import type { InputDistribution } from "./uncertainty";
import type { StudyValidationReport } from "./study-model";
import { download } from "./files";

const props = defineProps<{ study: Study }>();
const st = useProject();
const plan = computed(() => {
  try {
    return buildStudyPlan(props.study);
  } catch {
    return undefined;
  }
});
const variables = computed(() =>
  props.study.snapshot.variables.filter((v) => isProvided(props.study, v.id)),
);
const source = ref<AnalysisSettings["source"]>("independent");
const analysis = ref<AnalysisSettings["analysis"]>("propagation");
const count = ref(1000);
const trajectories = ref(12);
const seed = ref(42);
const vary = ref<string[]>([]);
const allowPartialPosterior = ref(false);
const outputs = ref(plan.value?.objectives.map(({ id }) => id) ?? []);
const rules = ref(
  plan.value?.constraints.map(({ definition }) => definition.id) ?? [],
);
const base = ref(
  Object.fromEntries(
    variables.value.map((v) => {
      const node = props.study.nodes[v.id];
      return [
        v.id,
        node.value ??
          (v.representation === "categorical"
            ? (node.categories?.[0] ?? v.states[0])
            : node.min !== undefined && node.max !== undefined
              ? node.min / 2 + node.max / 2
              : 0),
      ];
    }),
  ) as Record<string, StudyValue>,
);
const inputs = ref<Record<string, InputDistribution>>({});
const inputRows = computed(() =>
  variables.value.map((variable) => ({
    variable,
    distribution: inputs.value[variable.id],
  })),
);
const availableOutputs = computed(() =>
  props.study.snapshot.variables.filter(
    (v) => v.columnId && !isProvided(props.study, v.id),
  ),
);
const busy = ref(false);
const error = ref("");
type Result = AnalysisResult & {
  report: StudyValidationReport;
  fittedRevision: string;
};
const run = shallowRef<{
  settings: AnalysisSettings;
  result: Result;
  name: string;
  id: string;
  problem: Study;
}>();
const candidates = computed(() => {
  const archived = (st.project.studyArchives ?? [])
    .filter((item) => item.problem.sourceHash === props.study.sourceHash)
    .flatMap((archive) =>
      archive.runs.flatMap((item) =>
        item.designs
          .filter((row) => row.predicted.pareto)
          .slice(0, 100)
          .map((row) => ({
            id: archive.id + "-" + item.domain + "-" + row.id,
            label: item.domain + " · " + row.id,
            inputs: row.inputs,
          })),
      ),
    );
  const shortlisted = (st.project.analyticsTables ?? [])
    .filter(
      (table) =>
        table.datasetHash === props.study.sourceHash &&
        table.provenance?.includes("surrogate-predicted feasibility"),
    )
    .flatMap((table) =>
      table.rows.map((row) => ({
        id: table.id + "-" + row.id,
        label: table.name + " · " + row.id,
        inputs: row.values,
      })),
    );
  return [...archived, ...shortlisted];
});
function applyCandidate(id: string) {
  const point = candidates.value.find((item) => item.id === id);
  if (!point) return;
  for (const v of variables.value) {
    if (point.inputs[v.id] !== undefined) base.value[v.id] = point.inputs[v.id];
  }
}
function setDistribution(v: Variable, kind: InputDistribution["kind"]) {
  const center = Number(base.value[v.id]);
  const node = props.study.nodes[v.id];
  const range =
    node.min === undefined || node.max === undefined
      ? 1
      : (node.max - node.min) / 10;
  const width = range || Math.max(1, Math.abs(center) * 0.1);
  const low = center - width,
    high = center + width;
  if (kind === "fixed") delete inputs.value[v.id];
  else if (kind === "categorical")
    inputs.value[v.id] = { kind, values: [...(node.categories ?? v.states)] };
  else if (kind === "normal")
    inputs.value[v.id] = { kind, low, high, mean: center, sigma: width / 3 };
  else if (kind === "triangular")
    inputs.value[v.id] = { kind, low, high, mode: center };
  else inputs.value[v.id] = { kind, low, high };
}
const fmt = (n: number) => Number(n.toPrecision(5));
const pct = (number: number) => (number * 100).toFixed(2) + "%";
const label = (id: string) =>
  (run.value?.problem ?? props.study).snapshot.variables.find(
    (v) => v.id === id,
  )?.label ?? id;
async function analyse() {
  if (!st.dataset || busy.value || !outputs.value.length) return;
  const problem = JSON.parse(JSON.stringify(props.study)) as Study;
  problem.analysisOutputs = [...outputs.value];
  const dataset = JSON.parse(JSON.stringify(st.dataset));
  const settings: AnalysisSettings = JSON.parse(
    JSON.stringify({
      source: source.value,
      analysis: source.value === "independent" ? analysis.value : "propagation",
      outputs: outputs.value,
      rules: rules.value,
      inputs: inputs.value,
      vary: vary.value.filter(
        (id) =>
          source.value !== "posterior" || props.study.targetIds.includes(id),
      ),
      allowPartialPosterior: allowPartialPosterior.value,
      count: count.value,
      trajectories: trajectories.value,
      seed: seed.value,
      base: base.value,
    }),
  );
  busy.value = true;
  error.value = "";
  try {
    const result = (await surrogateClient.request(
      "uncertainty",
      { ...settings, study: problem, dataset },
      { timeout: 120000 },
    )) as Result;
    if (st.project.id !== problem.snapshot.id) return;
    run.value = {
      result,
      settings,
      problem,
      id: crypto.randomUUID(),
      name: "Uncertainty · " + new Date().toLocaleString(),
    };
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function exportRun() {
  if (!run.value) return;
  download(
    "pdopt-uncertainty.json",
    JSON.stringify(run.value, null, 2),
    "application/json",
  );
}
function save() {
  if (!run.value) return;
  const { id, name, settings, result, problem } = run.value;
  const labels = new Set([...Object.keys(settings.base), ...settings.outputs]);
  const axes: AnalyticsTable["axes"] = problem.snapshot.variables
    .filter((v) => labels.has(v.id))
    .map((v) => ({
      id: v.id,
      label: v.label,
      categories: v.representation === "categorical" ? v.states : undefined,
      origin: settings.outputs.includes(v.id)
        ? "predicted"
        : settings.source !== "independent"
          ? settings.vary.includes(v.id)
            ? "sampled"
            : "fixed"
          : settings.inputs[v.id]
            ? "sampled"
            : "fixed",
    }));
  axes.push({
    id: "status",
    label: "Joint feasibility",
    categories: ["Pass", "Violated", "Unevaluable"],
    origin: "derived",
  });
  try {
    st.saveAnalytics({
      id,
      name,
      seed: settings.seed,
      datasetHash: problem.sourceHash,
      provenance: JSON.stringify({
        version: 1,
        problem,
        settings,
        modelRevision: result.fittedRevision,
      }),
      axes,
      rows: result.results.map((row, i) => ({
        id: "draw-" + (i + 1),
        values: { ...row.inputs, ...row.outputs, status: row.status },
      })),
    });
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onBeforeUnmount(() => {
  if (busy.value) surrogateClient.cancel();
});
</script>

<template>
  <section class="study-run" aria-label="Uncertainty and sensitivity">
    <p>
      Propagate input uncertainty through the fitted surrogate. Use the held-out
      errors to judge the predictions near engineering limits.
    </p>
    <div class="study-toolbar">
      <label class="field"
        >Input source
        <select v-model="source" :disabled="busy">
          <option value="independent">Independent distributions</option>
          <option value="empirical">Empirical joint rows</option>
          <option v-if="study.groupId" value="posterior">
            Joint posterior · uniform within bins
          </option>
          <option v-if="study.groupId" value="posterior-observed">
            Joint posterior · observed rows
          </option>
        </select>
      </label>
      <label v-if="source === 'independent'" class="field"
        >Analysis<select v-model="analysis" :disabled="busy">
          <option value="propagation">Monte Carlo propagation</option>
          <option value="morris">Morris sensitivity screening</option>
        </select></label
      >
      <label
        v-if="source !== 'independent' || analysis === 'propagation'"
        class="field"
        >Draws<input
          type="number"
          min="1"
          max="5000"
          v-model.number="count"
          :disabled="busy"
      /></label>
      <label v-else class="field"
        >Trajectories<input
          type="number"
          min="2"
          max="100"
          v-model.number="trajectories"
          :disabled="busy"
      /></label>
      <label class="field"
        >Uncertainty seed<input
          type="number"
          min="0"
          max="4294967295"
          v-model.number="seed"
          :disabled="busy"
      /></label>
      <label v-if="candidates.length" class="field"
        >Start from design<select
          :disabled="busy"
          @change="applyCandidate(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Enter inputs manually</option>
          <option v-for="point in candidates" :key="point.id" :value="point.id">
            {{ point.label }}
          </option>
        </select></label
      >
    </div>
    <label v-if="source === 'posterior-observed'" class="check">
      <input type="checkbox" v-model="allowPartialPosterior" :disabled="busy" />
      Use the observed subset if some cells lack support
    </label>
    <details open>
      <summary>Input values and distributions</summary>
      <fieldset
        v-for="{ variable: v, distribution } in inputRows"
        :key="v.id"
        :disabled="busy"
        class="analysis-input"
      >
        <legend>{{ v.label }}</legend>
        <label class="field"
          >Base value<select
            v-if="v.representation === 'categorical'"
            v-model="base[v.id]"
          >
            <option v-for="value in v.states" :key="value">
              {{ value }}
            </option></select
          ><input v-else type="number" step="any" v-model.number="base[v.id]"
        /></label>
        <template v-if="source === 'independent'">
          <label class="field"
            >Distribution<select
              :value="distribution?.kind ?? 'fixed'"
              @change="
                setDistribution(
                  v,
                  ($event.target as HTMLSelectElement)
                    .value as InputDistribution['kind'],
                )
              "
            >
              <option value="fixed">Fixed</option>
              <option
                v-if="v.representation === 'categorical'"
                value="categorical"
              >
                Equally weighted categories
              </option>
              <template v-else>
                <option value="uniform">Uniform</option>
                <option value="triangular">Triangular</option>
                <option value="normal">Bounded normal</option>
              </template>
            </select></label
          >
          <template v-if="distribution && 'low' in distribution">
            <label class="field"
              >Lower<input
                type="number"
                step="any"
                v-model.number="distribution.low"
            /></label>
            <label class="field"
              >Upper<input
                type="number"
                step="any"
                v-model.number="distribution.high"
            /></label>
            <label v-if="distribution.kind === 'triangular'" class="field"
              >Mode<input
                type="number"
                step="any"
                v-model.number="distribution.mode"
            /></label>
            <template v-if="distribution.kind === 'normal'">
              <label class="field"
                >Mean<input
                  type="number"
                  step="any"
                  v-model.number="distribution.mean"
              /></label>
              <label class="field"
                >Standard deviation<input
                  type="number"
                  min="0"
                  step="any"
                  v-model.number="distribution.sigma"
              /></label>
            </template>
          </template>
          <label v-if="distribution?.kind === 'categorical'" class="field"
            >Allowed categories<select multiple v-model="distribution.values">
              <option v-for="value in v.states" :key="value">
                {{ value }}
              </option>
            </select></label
          >
        </template>
        <label v-else class="check"
          ><input
            v-model="vary"
            :value="v.id"
            type="checkbox"
            :disabled="
              source === 'posterior' && !study.targetIds.includes(v.id)
            "
          />
          Vary jointly</label
        >
      </fieldset>
    </details>
    <details>
      <summary>Outputs and failure criteria</summary>
      <fieldset :disabled="busy">
        <legend>Model outputs</legend>
        <label
          v-for="response in availableOutputs"
          :key="response.id"
          class="check"
        >
          <input v-model="outputs" type="checkbox" :value="response.id" />{{
            response.label
          }}
        </label>
      </fieldset>
      <fieldset :disabled="busy">
        <legend>Failure criteria</legend>
        <label
          v-for="{ definition } in plan?.constraints"
          :key="definition.id"
          class="check"
        >
          <input v-model="rules" type="checkbox" :value="definition.id" />{{
            constraintLabel(study, definition)
          }}
        </label>
      </fieldset>
    </details>
    <div class="study-toolbar">
      <button
        class="primary"
        :disabled="busy || !st.dataset || !outputs.length"
        @click="analyse"
      >
        Run uncertainty analysis
      </button>
      <button v-if="busy" @click="surrogateClient.cancel()">
        Cancel uncertainty analysis
      </button>
      <span v-if="busy" role="status">Evaluating surrogate predictions…</span>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="run">
      <h3>
        {{
          run.settings.analysis === "morris"
            ? "Sensitivity results"
            : "Propagation results"
        }}
      </h3>
      <p role="status">
        {{ run.result.results.length }} model evaluations ·
        {{ run.result.valid }} evaluable ·
        {{ run.result.results.length - run.result.valid }} unevaluable ·
        {{ run.result.results.filter((row) => row.outside.length).length }}
        outside observed input ranges.
      </p>
      <p v-if="run.result.posteriorSupport !== undefined">
        Observed support {{ pct(run.result.posteriorSupport) }} of the joint
        posterior.
      </p>
      <template v-if="run.settings.analysis === 'propagation'">
        <p v-if="run.result.pass && run.settings.rules.length">
          Joint pass rate {{ pct(run.result.pass.rate) }} over
          {{ run.result.pass.total }} evaluations. 95% Wilson interval
          {{ pct(run.result.pass.low) }}–{{ pct(run.result.pass.high) }}.
        </p>
        <ul v-if="run.result.violations.length">
          <li v-for="rule in run.result.violations" :key="rule.id">
            {{
              constraintLabel(
                run.problem,
                run.problem.constraints!.find((item) => item.id === rule.id)!,
              )
            }}
            <template v-if="rule.estimate">
              · {{ rule.estimate.events }}/{{ rule.estimate.total }} violations
              ({{ pct(rule.estimate.rate) }}) · 95% Wilson interval
              {{ pct(rule.estimate.low) }}–{{
                pct(rule.estimate.high)
              }}</template
            >
            <template v-else> · No evaluable cases</template>
          </li>
        </ul>
        <div v-for="output in run.result.output" :key="output.id">
          <strong>{{ label(output.id) }}</strong>
          <template v-if="output.summary">
            · {{ output.summary.n }} predictions · Mean
            {{ fmt(output.summary.mean) }} · SD {{ fmt(output.summary.sd) }} ·
            P5 {{ fmt(output.summary.p05) }} · P50
            {{ fmt(output.summary.p50) }} · P95
            {{ fmt(output.summary.p95) }}</template
          >
          <template v-for="(n, value) in output.categorical" :key="value">
            · {{ value }} {{ n }}</template
          >
        </div>
      </template>
      <p
        v-for="effect in run.result.effects"
        :key="effect.id + effect.response"
      >
        {{ label(effect.id) }} → {{ label(effect.response) }} · Mean absolute
        effect {{ fmt(effect.meanAbsolute) }} · SD {{ fmt(effect.spread) }} ·
        {{ effect.count }} transitions
      </p>
      <details v-if="run.result.conditional.length">
        <summary>Conditional associations in the sampled population</summary>
        <div
          v-for="relation in run.result.conditional"
          :key="relation.id + relation.response"
        >
          <strong
            >{{ label(relation.id) }} / {{ label(relation.response) }}</strong
          >
          <p v-for="group in relation.groups" :key="group.state">
            {{ group.state }} · {{ group.count }} draws
            <template v-if="group.response">
              · P5 {{ fmt(group.response.p05) }} · P50
              {{ fmt(group.response.p50) }} · P95
              {{ fmt(group.response.p95) }}</template
            >
            <template v-if="group.violation && run.settings.rules.length">
              · {{ pct(group.violation.rate) }} violated ({{
                group.violation.total
              }}
              evaluable)</template
            >
          </p>
        </div>
      </details>
      <details>
        <summary>Held-out surrogate errors</summary>
        <ul>
          <li v-for="metric in run.result.report.validation" :key="metric.id">
            {{ label(metric.id) }} · {{ metric.metric }}
            {{ metric.holdout ? fmt(metric.value) : "Unavailable" }} ·
            {{ metric.holdout }} held-out rows
          </li>
        </ul>
      </details>
      <div class="study-toolbar">
        <button @click="exportRun">Download uncertainty run</button>
        <button @click="save">Save and explore in Visual Analytics</button>
      </div>
    </template>
  </section>
</template>
