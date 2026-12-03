<script setup lang="ts">
import { computed, ref } from "vue";
import type { GraphDirection, GraphRoleColors } from "./graph-export";
import { defaultGraphAppearance, graphSpacing } from "./graph-appearance";
import { useProject } from "./store";
import { download, downloadBytes, svgToPng } from "./files";

const props = defineProps<{ probabilities?: boolean }>();
const st = useProject();
const dialog = ref<HTMLDialogElement>();
const format = ref<"svg" | "png">("svg");
const direction = ref<GraphDirection>("auto");
const colors = ref<GraphRoleColors>({ evidence: "#ffedc7", target: "#dbeafe" });
const appearance = ref({
  ...defaultGraphAppearance,
  showNodeDetails: !!props.probabilities,
});
const detailPreset = ref(props.probabilities ? "targets" : "none");
const customIds = ref<string[]>([]);
const showEvidence = ref(!!props.probabilities);
const probabilityBars = ref(!!props.probabilities);
const busy = computed(() => rendering.value || saving.value);
const connections = [
  {
    label: "Line thickness",
    key: "edgeWidth",
    min: 0.5,
    max: 5,
    step: 0.25,
    initial: 1,
  },
  {
    label: "Incoming arrowhead spacing",
    key: "headSpacing",
    min: 3,
    max: 30,
    step: 1,
    initial: 14,
  },
  {
    label: "Outgoing tail spacing",
    key: "tailSpacing",
    min: 3,
    max: 30,
    step: 1,
    initial: 14,
  },
] as const;
const svg = ref("");
const error = ref("");
const rendering = ref(false);
const saving = ref(false);
const preview = computed(
  () =>
    svg.value &&
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.value),
);

function show() {
  dialog.value?.showModal();
  void render();
}

async function render() {
  svg.value = "";
  error.value = "";
  rendering.value = true;
  try {
    const image = await st.exportGraph(
      !!props.probabilities,
      direction.value,
      colors.value,
      {
        ...appearance.value,
        showNodeDetails: props.probabilities
          ? detailPreset.value !== "none"
          : appearance.value.showNodeDetails,
        showEvidence: props.probabilities
          ? showEvidence.value
          : appearance.value.showNodeDetails,
        probabilityBars: probabilityBars.value,
        detailIds:
          detailPreset.value === "custom"
            ? [...customIds.value]
            : detailPreset.value === "targets" ||
                detailPreset.value === "evidence"
              ? [
                  ...(st.resultSnapshot?.queryGroups[0]?.targetIds ?? []),
                  ...(detailPreset.value === "evidence"
                    ? Object.keys(st.resultSnapshot?.evidence ?? {})
                    : []),
                ]
              : undefined,
      },
    );
    if (image) svg.value = image.svg;
    else
      error.value =
        st.error || "Could not render the network image. Try again.";
  } finally {
    rendering.value = false;
  }
}

async function save() {
  const image = svg.value;
  if (!image || saving.value) return;
  error.value = "";
  if (format.value === "svg") {
    download("pdopt-bn-network.svg", image, "image/svg+xml");
    return;
  }
  saving.value = true;
  try {
    const png = await svgToPng(image);
    downloadBytes("pdopt-bn-network.png", png, "image/png");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

function close() {
  if (rendering.value) st.cancel();
}
</script>

<template>
  <button
    type="button"
    aria-haspopup="dialog"
    @click="show"
    :disabled="
      st.busy || !st.project.variables.length || (probabilities && !st.current)
    "
  >
    Export network image
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="workspace-dialog figure-dialog"
      aria-label="Export network image"
      @close="close"
    >
      <header class="workspace-dialog-heading">
        <h2>Export network image</h2>
        <form method="dialog"><button autofocus>Close</button></form>
      </header>
      <div class="figure-export-content graph-export-content">
        <div class="graph-export-options">
          <div class="graph-settings">
            <label class="field"
              >Image format
              <select v-model="format" :disabled="saving">
                <option value="svg">SVG (vector)</option>
                <option value="png">PNG</option>
              </select>
            </label>
            <details open>
              <summary>Layout</summary>
              <label class="field"
                >Layout direction
                <select
                  v-model="direction"
                  :disabled="rendering || saving"
                  @change="render"
                >
                  <option value="auto">Auto (connection sides)</option>
                  <option value="TB">Top to bottom</option>
                  <option value="BT">Bottom to top</option>
                  <option value="LR">Left to right</option>
                  <option value="RL">Right to left</option>
                </select>
              </label>
              <label class="field">
                Within-layer spacing
                <input
                  type="range"
                  aria-label="Within-layer spacing"
                  :min="graphSpacing.sameRank.min"
                  :max="graphSpacing.sameRank.max"
                  step="0.01"
                  v-model.number="appearance.sameRank"
                  :disabled="rendering || saving"
                  @change="render"
                />
              </label>
              <label class="field">
                Between-layer spacing
                <input
                  type="range"
                  aria-label="Between-layer spacing"
                  :min="graphSpacing.betweenRanks.min"
                  :max="graphSpacing.betweenRanks.max"
                  step="0.01"
                  v-model.number="appearance.betweenRanks"
                  :disabled="rendering || saving"
                  @change="render"
                />
              </label>
              <label v-if="!probabilities" class="check">
                <input
                  type="checkbox"
                  v-model="appearance.showNodeDetails"
                  :disabled="rendering || saving"
                  @change="render"
                />
                Show node details
              </label>
            </details>
            <details open>
              <summary>Connections</summary>
              <label class="field"
                >Edge routing
                <select
                  :value="appearance.routing ?? 'curved'"
                  :disabled="busy"
                  @change="
                    appearance.routing = ($event.target as HTMLSelectElement)
                      .value as 'curved' | 'straight';
                    render();
                  "
                >
                  <option value="curved">Curved</option>
                  <option value="straight">Prefer straight</option>
                </select>
              </label>
              <label
                v-for="control in connections"
                :key="control.key"
                class="field"
              >
                {{ control.label }}
                <input
                  type="range"
                  :aria-label="control.label"
                  :min="control.min"
                  :max="control.max"
                  :step="control.step"
                  :value="appearance[control.key] ?? control.initial"
                  :disabled="busy"
                  @change="
                    appearance[control.key] = (
                      $event.target as HTMLInputElement
                    ).valueAsNumber;
                    render();
                  "
                />
              </label>
            </details>
            <details open>
              <summary>Node contents</summary>
              <template v-if="probabilities">
                <label class="field"
                  >Show state probabilities
                  <select
                    v-model="detailPreset"
                    :disabled="busy"
                    @change="
                      if (detailPreset === 'none') showEvidence = false;
                      render();
                    "
                  >
                    <option value="none">Names only</option>
                    <option value="targets">Query targets</option>
                    <option value="evidence">Targets and evidence</option>
                    <option value="all">All variables</option>
                    <option value="custom">Custom selection</option>
                  </select>
                </label>
                <div
                  v-if="detailPreset === 'custom'"
                  class="graph-variable-list"
                >
                  <label
                    v-for="variable in st.project.variables"
                    :key="variable.id"
                    class="check"
                  >
                    <input
                      v-model="customIds"
                      type="checkbox"
                      :value="variable.id"
                      :disabled="busy"
                      @change="render"
                    />{{ variable.label }}
                  </label>
                </div>
                <label class="field"
                  >Probability display
                  <select
                    v-model="probabilityBars"
                    :disabled="busy || detailPreset === 'none'"
                    @change="render"
                  >
                    <option :value="true">Bars with percentages</option>
                    <option :value="false">Percentages</option>
                  </select>
                </label>
                <label class="check"
                  ><input
                    v-model="showEvidence"
                    type="checkbox"
                    :disabled="busy"
                    @change="render"
                  />
                  Show evidence conditions</label
                >
              </template>
              <label class="check">
                <input
                  type="checkbox"
                  v-model="appearance.noNodeColours"
                  :disabled="rendering || saving"
                  @change="render"
                />
                No node colours
              </label>
              <label class="field graph-colour">
                Evidence nodes
                <input
                  type="color"
                  v-model="colors.evidence"
                  :disabled="rendering || saving || appearance.noNodeColours"
                  @change="render"
                />
              </label>
              <label class="field graph-colour">
                Query target nodes
                <input
                  type="color"
                  v-model="colors.target"
                  :disabled="rendering || saving || appearance.noNodeColours"
                  @change="render"
                />
              </label>
            </details>
          </div>
          <div class="graph-export-actions">
            <button class="primary" :disabled="!svg || saving" @click="save">
              Download network image
            </button>
            <button v-if="rendering" @click="st.cancel()">
              Cancel computation
            </button>
            <button v-else-if="!svg && error" @click="render">
              Retry preview
            </button>
          </div>
        </div>
        <p v-if="rendering" role="status">Rendering network preview…</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <div
          v-if="preview"
          class="figure-preview network-image-preview"
          tabindex="0"
          aria-label="Network image preview"
        >
          <img :src="preview" alt="Preview of the exported network image" />
        </div>
      </div>
    </dialog>
  </Teleport>
</template>
