<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { download, downloadBytes, pngSizeSupported, svgToPng } from "./files";
import {
  figurePalettes,
  renderQueryFigure,
  type FigurePalette,
  type HistogramDistribution,
  type QueryFigureData,
} from "./query-figure";

const props = defineProps<{
  data: QueryFigureData;
  caption: string;
  priorCaption?: string;
  heatmapPalette: FigurePalette;
  digits: number;
}>();
const dialog = ref<HTMLDialogElement>();
const open = ref(false);
const format = ref<"svg" | "png">("svg");
const widthMm = ref(180);
const autoHeight = ref(true);
const heightMm = ref(120);
const showColorbar = ref(true);
const showSlices = ref(true);
const colorbarDigits = ref<number | null>(null);
const colorbarThickness = ref<number | null>(null);
const colorbarLength = ref(100);
const hasColorbar = computed(
  () => props.data.kind === "heatmap" || props.data.kind === "cube",
);
const hasSlices = computed(
  () =>
    slice.value.length > 0 ||
    (props.data.kind === "cube" && props.data.mode !== "solid"),
);
const textSizes = reactive({
  axes: 100,
  ticks: 100,
  caption: 100,
  slices: 100,
  colorbarTitle: 100,
  colorbarTicks: 100,
});
const textControls = computed(() =>
  (
    [
      { key: "axes", name: "Axis names", visible: true },
      { key: "ticks", name: "Plot ticks and values", visible: true },
      {
        key: "caption",
        name: "Caption text",
        visible: captionMode.value !== "none",
      },
      {
        key: "slices",
        name: "Slice label text",
        visible: hasSlices.value && showSlices.value,
      },
      {
        key: "colorbarTitle",
        name: "Colorbar title",
        visible: hasColorbar.value && showColorbar.value,
      },
      {
        key: "colorbarTicks",
        name: "Colorbar tick text",
        visible: hasColorbar.value && showColorbar.value,
      },
    ] as const
  ).filter((control) => control.visible),
);
const dpi = ref(300);
const compact = ref(false);
const captionMode = ref<"query" | "custom" | "none">("query");
const customCaption = ref("");
const palette = ref<FigurePalette>("teal");
const distribution = ref<HistogramDistribution>("posterior");
const exportData = computed(() =>
  props.data.kind === "histogram"
    ? { ...props.data, distribution: distribution.value }
    : props.data,
);
const hiddenSlices = ref<string[]>([]);
const slice = computed(() =>
  props.data.kind === "heatmap" ? props.data.slice : [],
);
const caption = computed(() => {
  if (captionMode.value === "query")
    return props.data.kind === "histogram" && distribution.value === "prior"
      ? (props.priorCaption ?? props.caption)
      : props.caption;
  if (captionMode.value === "custom") return customCaption.value.trim();
  return "";
});
function toggleSlice(id: string, checked: boolean) {
  hiddenSlices.value = checked
    ? hiddenSlices.value.filter((value) => value !== id)
    : [...hiddenSlices.value, id];
}
const busy = ref(false);
const error = ref("");
const validWidth = computed(
  () =>
    Number.isFinite(widthMm.value) &&
    widthMm.value >= 30 &&
    widthMm.value <= 600,
);
const validHeight = computed(
  () =>
    autoHeight.value ||
    (Number.isFinite(heightMm.value) &&
      heightMm.value >= 30 &&
      heightMm.value <= 600),
);
const validColorbar = computed(
  () =>
    !hasColorbar.value ||
    !showColorbar.value ||
    ((colorbarDigits.value === null ||
      (Number.isInteger(colorbarDigits.value) &&
        colorbarDigits.value >= 0 &&
        colorbarDigits.value <= 8)) &&
      (colorbarThickness.value === null ||
        (Number.isFinite(colorbarThickness.value) &&
          colorbarThickness.value >= 2 &&
          colorbarThickness.value <= 40))),
);
const figure = computed(() =>
  open.value && validWidth.value && validHeight.value && validColorbar.value
    ? renderQueryFigure(exportData.value, widthMm.value, {
        caption: caption.value,
        palette:
          props.data.kind === "bars" || props.data.kind === "histogram"
            ? palette.value
            : props.heatmapPalette,
        digits: props.digits,
        hiddenSlices: hiddenSlices.value,
        compact: compact.value,
        heightMm: autoHeight.value ? undefined : heightMm.value,
        showColorbar: showColorbar.value,
        showSlices: showSlices.value,
        colorbarDigits: colorbarDigits.value ?? undefined,
        colorbarThickness: colorbarThickness.value ?? undefined,
        colorbarLength: colorbarLength.value / 100,
        axisScale: textSizes.axes / 100,
        tickScale: textSizes.ticks / 100,
        captionScale: textSizes.caption / 100,
        sliceScale: textSizes.slices / 100,
        colorbarTitleScale: textSizes.colorbarTitle / 100,
        colorbarTickScale: textSizes.colorbarTicks / 100,
      })
    : undefined,
);
const preview = computed(() =>
  figure.value
    ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(figure.value.svg)
    : undefined,
);
const pngSize = computed(
  () =>
    figure.value && {
      width: Math.round((widthMm.value * dpi.value) / 25.4),
      height: Math.round((figure.value.heightMm * dpi.value) / 25.4),
      dpi: dpi.value,
    },
);
const pngTooLarge = computed(
  () =>
    format.value === "png" &&
    pngSize.value &&
    !pngSizeSupported(pngSize.value.width, pngSize.value.height),
);

function show() {
  if (props.data.kind === "histogram")
    distribution.value = props.data.distribution;
  error.value = "";
  open.value = true;
  dialog.value?.showModal();
}

async function save() {
  const image = figure.value;
  if (!image || pngTooLarge.value || busy.value) return;
  const filename =
    props.data.kind === "heatmap"
      ? "query-heatmap"
      : props.data.kind === "cube"
        ? "query-probability-cube"
        : "query-probabilities";
  error.value = "";
  if (format.value === "svg") {
    download(filename + ".svg", image.svg, "image/svg+xml");
    return;
  }
  busy.value = true;
  try {
    const bytes = await svgToPng(image.svg, pngSize.value!);
    downloadBytes(filename + ".png", bytes, "image/png");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button type="button" aria-haspopup="dialog" @click="show">
    Export figure
  </button>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="workspace-dialog figure-dialog"
      aria-labelledby="figure-export-title"
      @close="open = false"
    >
      <header class="workspace-dialog-heading">
        <h2 id="figure-export-title">Export query figure</h2>
        <form method="dialog"><button autofocus>Close</button></form>
      </header>
      <div class="figure-export-content">
        <div class="figure-export-controls">
          <label class="field"
            >Figure format
            <select v-model="format">
              <option value="svg">SVG (vector)</option>
              <option value="png">PNG</option>
            </select>
          </label>
          <label class="field"
            >Width (mm)
            <input
              type="number"
              v-model.number="widthMm"
              min="30"
              max="600"
              step="any"
            />
          </label>
          <label class="check"
            ><input v-model="autoHeight" type="checkbox" /> Auto height</label
          >
          <label v-if="!autoHeight" class="field"
            >Height (mm)
            <input
              v-model.number="heightMm"
              type="number"
              min="30"
              max="600"
              step="any"
            />
          </label>
          <label v-if="format === 'png'" class="field"
            >Resolution
            <select v-model.number="dpi">
              <option :value="300">300 dpi</option>
              <option :value="600">600 dpi</option>
            </select>
          </label>
          <label v-if="data.kind === 'histogram'" class="field">
            Distribution
            <select v-model="distribution">
              <option value="posterior">Posterior</option>
              <option value="prior">Prior</option>
            </select>
          </label>
          <label
            v-if="data.kind === 'bars' || data.kind === 'histogram'"
            class="field"
          >
            Colour scheme
            <select v-model="palette">
              <option
                v-for="(_, name) in figurePalettes"
                :key="name"
                :value="name"
              >
                {{ name === "teal" ? "Teal (PDOPT)" : name }}
              </option>
            </select>
          </label>
          <label class="field">
            Caption
            <select v-model="captionMode">
              <option value="query">Query expression</option>
              <option value="custom">Custom caption</option>
              <option value="none">No caption</option>
            </select>
          </label>
          <button
            class="primary"
            :disabled="!figure || pngTooLarge || busy"
            @click="save"
          >
            Download {{ format.toUpperCase() }}
          </button>
        </div>
        <fieldset class="figure-slice-options">
          <legend>Layout and visibility</legend>
          <div class="figure-export-controls">
            <label class="check"
              ><input v-model="compact" type="checkbox" /> Compact layout</label
            >
            <label v-if="hasSlices" class="check"
              ><input v-model="showSlices" type="checkbox" /> Show slice
              labels</label
            >
            <label v-if="hasColorbar" class="check"
              ><input v-model="showColorbar" type="checkbox" /> Show
              colorbar</label
            >
          </div>
        </fieldset>
        <fieldset
          v-if="hasColorbar && showColorbar"
          class="figure-slice-options"
        >
          <legend>Colorbar</legend>
          <div class="figure-export-controls">
            <label class="field"
              >Colorbar decimal places
              <input
                type="number"
                min="0"
                max="8"
                step="1"
                :value="colorbarDigits ?? ''"
                :placeholder="String(digits)"
                @input="
                  colorbarDigits =
                    ($event.target as HTMLInputElement).value === ''
                      ? null
                      : ($event.target as HTMLInputElement).valueAsNumber
                "
              />
            </label>
            <label class="field"
              >Colorbar thickness
              <input
                type="number"
                min="2"
                max="40"
                step="any"
                :value="colorbarThickness ?? ''"
                :placeholder="data.kind === 'cube' ? '9' : '12'"
                @input="
                  colorbarThickness =
                    ($event.target as HTMLInputElement).value === ''
                      ? null
                      : ($event.target as HTMLInputElement).valueAsNumber
                "
              />
            </label>
            <label class="field"
              >Colorbar length ({{ colorbarLength }}%)
              <input
                type="range"
                min="25"
                max="100"
                step="5"
                aria-label="Colorbar length"
                v-model.number="colorbarLength"
              />
            </label>
          </div>
        </fieldset>
        <fieldset class="figure-slice-options">
          <legend>Text sizes</legend>
          <div class="figure-export-controls">
            <label
              v-for="control in textControls"
              :key="control.key"
              class="field"
            >
              {{ control.name }} ({{ textSizes[control.key] }}%)
              <input
                type="range"
                min="60"
                max="180"
                step="5"
                :aria-label="control.name + ' size'"
                v-model.number="textSizes[control.key]"
              />
            </label>
          </div>
        </fieldset>
        <label v-if="captionMode === 'custom'" class="field figure-caption">
          Custom caption
          <textarea v-model="customCaption" rows="2" maxlength="600"></textarea>
        </label>
        <fieldset
          v-if="slice.length && showSlices"
          class="figure-slice-options"
        >
          <legend>Slice labels</legend>
          <label v-for="entry in slice" :key="entry.id" class="check">
            <input
              type="checkbox"
              :checked="!hiddenSlices.includes(entry.id)"
              @change="
                toggleSlice(
                  entry.id,
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            {{ entry.label }}
          </label>
        </fieldset>
        <p v-if="!validWidth || !validHeight">
          Enter dimensions between 30 and 600 mm.
        </p>
        <p v-else-if="!validColorbar">
          Enter 0–8 decimal places and a colorbar thickness of 2–40.
        </p>
        <p v-else-if="figure" class="tiny">
          {{ widthMm }} × {{ figure.heightMm.toFixed(1) }} mm
          <template v-if="format === 'png' && pngSize">
            · {{ pngSize.width }} × {{ pngSize.height }} px
          </template>
          · {{ figure.textPoints.toFixed(1) }} pt plot ticks
        </p>
        <p v-if="pngTooLarge" role="status">
          Reduce the width or resolution, or choose SVG.
        </p>
        <p v-if="error" role="alert">{{ error }}</p>
        <div
          v-if="preview"
          class="figure-preview"
          tabindex="0"
          aria-label="Figure preview at export width"
        >
          <img
            :src="preview"
            :style="{ width: widthMm + 'mm' }"
            alt="Preview of the exported query figure"
          />
        </div>
      </div>
    </dialog>
  </Teleport>
</template>
