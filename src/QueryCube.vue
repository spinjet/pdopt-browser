<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  cubeAxisColours,
  cubeAxisNames,
  cubePlotSize,
  cubePointValues,
  defaultCubeRotation,
  type CubeNormal,
  type CubeMode,
  cubeScene,
  type CubeFigure,
  type CubeRotation,
} from "./query-cube";
import {
  figurePalettes,
  probabilityPercent,
  renderCubePlot,
  type FigurePalette,
} from "./query-figure";

const props = defineProps<{
  data: CubeFigure;
  palette: FigurePalette;
  digits: number;
}>();
const rotation = defineModel<CubeRotation>("rotation", { required: true });
const zoom = defineModel<number>("zoom", { required: true });
const transparency = defineModel<number>("transparency", { required: true });
const mode = defineModel<CubeMode>("mode", { required: true });
const cutSide = defineModel<"low" | "high">("cutSide", { required: true });
const empty = computed(() => !cubeScene(props.data).faces.length);
const thresholdPercentOfMax = defineModel<number>("thresholdPercentOfMax", {
  required: true,
});
const emit = defineEmits<{ normal: [CubeNormal]; slice: [number] }>();
const svg = computed(() => renderCubePlot(props.data, props.palette));
const normalAxis = computed(() => props.data.axes[props.data.normal]);
const percent = (probability: number) =>
  probabilityPercent(probability, props.digits);
const tooltip = ref<{ index: number; x: number; y: number; above: boolean }>();
const pointValues = computed(() =>
  tooltip.value ? cubePointValues(props.data, tooltip.value.index) : [],
);
watch(
  () => props.data,
  () => {
    tooltip.value = undefined;
  },
);
function setZoom(value: number) {
  zoom.value = Math.min(2.6, Math.max(0.6, Math.round(value * 100) / 100));
}
function wheel(event: WheelEvent) {
  const delta =
    event.deltaY *
    (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
  setZoom(zoom.value * Math.exp(-delta * 0.002));
}
function reset() {
  rotation.value = { ...defaultCubeRotation };
  zoom.value = 1;
  transparency.value = 0;
}
function inspect(event: PointerEvent) {
  const cell = (event.target as Element).closest("[data-cube-cell]");
  if (!cell || event.pointerType === "touch") {
    tooltip.value = undefined;
    return;
  }
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const y = event.clientY - bounds.top;
  const above = y > bounds.height / 2;
  tooltip.value = {
    index: Number(cell.getAttribute("data-cube-cell")),
    x: Math.max(
      0,
      Math.min(event.clientX - bounds.left + 12, bounds.width - 244),
    ),
    y: y + (above ? -10 : 12),
    above,
  };
}

let pointer: { id: number; x: number; y: number } | undefined;
function rotate(yaw: number, pitch: number) {
  rotation.value = {
    yaw: ((((yaw + 180) % 360) + 360) % 360) - 180,
    pitch: Math.max(-89, Math.min(89, pitch)),
  };
}
function start(event: PointerEvent) {
  if (event.button !== 0 || pointer) return;
  tooltip.value = undefined;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (pointer?.id !== event.pointerId) {
    if (!pointer) inspect(event);
    return;
  }
  rotate(
    rotation.value.yaw + (event.clientX - pointer.x) * 0.5,
    rotation.value.pitch + (event.clientY - pointer.y) * 0.5,
  );
  pointer.x = event.clientX;
  pointer.y = event.clientY;
}
function end(event: PointerEvent) {
  if (pointer?.id === event.pointerId) pointer = undefined;
}
function keyboard(event: KeyboardEvent) {
  const { yaw, pitch } = rotation.value;
  switch (event.key) {
    case "ArrowLeft":
      rotate(yaw - 10, pitch);
      break;
    case "ArrowRight":
      rotate(yaw + 10, pitch);
      break;
    case "ArrowUp":
      rotate(yaw, pitch + 10);
      break;
    case "ArrowDown":
      rotate(yaw, pitch - 10);
      break;
    case "+":
    case "=":
      setZoom(zoom.value + 0.1);
      break;
    case "-":
      setZoom(zoom.value - 0.1);
      break;
    case "Home":
      reset();
      break;
    default:
      return;
  }
  event.preventDefault();
}
</script>

<template>
  <div class="cube-layout">
    <div
      class="query-cube"
      role="region"
      aria-label="Rotatable probability cube"
      aria-describedby="cube-instructions"
      tabindex="0"
      @pointerdown="start"
      @pointermove="move"
      @pointerleave="tooltip = undefined"
      @lostpointercapture="end"
      @wheel.prevent="wheel"
      @keydown.self="keyboard"
    >
      <svg
        :viewBox="`0 0 ${cubePlotSize} ${cubePlotSize}`"
        role="img"
        aria-label="3D joint probability cube"
        v-html="svg"
      />
      <div
        v-if="tooltip"
        class="cube-tooltip"
        role="tooltip"
        :class="{ 'cube-tooltip-above': tooltip.above }"
        :style="{ left: tooltip.x + 'px', top: tooltip.y + 'px' }"
      >
        <dl>
          <div v-for="(point, index) in pointValues" :key="index">
            <dt>{{ cubeAxisNames[index] }} · {{ point.label }}</dt>
            <dd>{{ point.value }}</dd>
          </div>
          <div>
            <dt>Joint probability</dt>
            <dd>{{ percent(data.probabilities[tooltip.index]) }}</dd>
          </div>
        </dl>
      </div>
    </div>
    <aside class="cube-sidebar" aria-label="3D view controls">
      <fieldset>
        <legend>Display</legend>
        <label class="field">
          Cube display
          <select v-model="mode">
            <option value="solid">Solid cube</option>
            <option value="cutaway">Cutaway</option>
            <option value="slice">Single slice</option>
          </select>
        </label>
        <template v-if="mode !== 'solid'">
          <label class="field">
            Slice normal
            <select
              :value="data.normal"
              @change="
                emit(
                  'normal',
                  Number(
                    ($event.target as HTMLSelectElement).value,
                  ) as CubeNormal,
                )
              "
            >
              <option
                v-for="(axis, index) in data.axes"
                :key="axis.index"
                :value="index"
              >
                {{ cubeAxisNames[index] }} · {{ axis.label }}
              </option>
            </select>
          </label>
          <label class="field">
            Slice value
            <select
              :value="data.sliceIndex"
              @change="
                emit(
                  'slice',
                  Number(($event.target as HTMLSelectElement).value),
                )
              "
            >
              <option
                v-for="(state, index) in normalAxis.states"
                :key="index"
                :value="index"
              >
                {{ state }}
              </option>
            </select>
          </label>
          <label v-if="mode === 'cutaway'" class="field">
            Remove layers from
            <select v-model="cutSide">
              <option value="high">High end</option>
              <option value="low">Low end</option>
            </select>
          </label>
        </template>
        <p v-if="empty" role="status">
          No positive-probability cells in this view meet the cutoff.
        </p>
        <button
          v-if="empty && thresholdPercentOfMax"
          type="button"
          @click="thresholdPercentOfMax = 0"
        >
          Clear threshold
        </button>
      </fieldset>
      <fieldset>
        <legend>View</legend>
        <label class="field cube-zoom">
          Minimum joint probability
          <input
            v-model.number="thresholdPercentOfMax"
            type="range"
            aria-label="Minimum joint probability"
            :aria-valuetext="percent(data.minProbability)"
            min="0"
            max="100"
            step="1"
            :disabled="data.max === 0"
          />
          <span
            >{{ percent(data.minProbability) }} of
            {{ percent(data.max) }} max</span
          >
        </label>
        <label class="field cube-zoom">
          Cube transparency
          <input
            v-model.number="transparency"
            type="range"
            aria-label="Cube transparency"
            :aria-valuetext="transparency + '%'"
            min="0"
            max="100"
            step="1"
          />
          <span>{{ transparency }}%</span>
        </label>
        <label class="field cube-zoom">
          Zoom
          <input
            type="range"
            aria-label="Zoom"
            min="0.6"
            max="2.6"
            step="0.01"
            v-model.number="zoom"
          />
          <span>{{ Math.round(zoom * 100) }}%</span>
        </label>
        <button type="button" @click="reset">Reset view</button>
      </fieldset>
      <div class="cube-legend" aria-label="Axes and colour scale">
        <h3>Axes</h3>
        <dl>
          <div v-for="(axis, index) in data.axes" :key="axis.index">
            <dt>
              <b :style="{ color: cubeAxisColours[index] }">{{
                cubeAxisNames[index]
              }}</b>
              · {{ axis.label }}
            </dt>
            <dd>{{ axis.states[0] }} → {{ axis.states.at(-1) }}</dd>
          </div>
        </dl>
        <h3>Joint probability</h3>
        <div
          class="heatmap-gradient"
          :style="{
            background: `linear-gradient(to right, ${figurePalettes[palette].join(',')})`,
          }"
        ></div>
        <div class="cube-scale-values">
          <span>{{ percent(0) }}</span
          ><span>{{ percent(data.max) }}</span>
        </div>
      </div>
      <p id="cube-instructions" class="tiny muted">
        Drag or use the arrow keys to rotate. Scroll or use + and − to zoom.
        Open Diagram for the 2D slice.
      </p>
    </aside>
  </div>
</template>
