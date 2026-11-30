<script setup lang="ts">
import { computed } from "vue";
import {
  defaultCubeRotation,
  type CubeFigure,
  type CubeRotation,
} from "./query-cube";
import { renderQueryFigure, type FigurePalette } from "./query-figure";

const props = defineProps<{
  data: CubeFigure;
  palette: FigurePalette;
  digits: number;
}>();
const rotation = defineModel<CubeRotation>("rotation", { required: true });
const svg = computed(
  () =>
    renderQueryFigure(props.data, 180, {
      palette: props.palette,
      digits: props.digits,
      caption: "",
      hiddenSlices: [],
    }).svg,
);

let pointer: { id: number; x: number; y: number } | undefined;
function rotate(yaw: number, pitch: number) {
  rotation.value = {
    yaw: ((((yaw + 180) % 360) + 360) % 360) - 180,
    pitch: Math.max(-89, Math.min(89, pitch)),
  };
}
function start(event: PointerEvent) {
  if (event.button !== 0 || pointer) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (pointer?.id !== event.pointerId) return;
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
    case "Home":
      rotation.value = { ...defaultCubeRotation };
      break;
    default:
      return;
  }
  event.preventDefault();
}
</script>

<template>
  <div
    class="query-cube"
    role="region"
    aria-label="Rotatable probability cube"
    aria-describedby="cube-instructions"
    tabindex="0"
    @pointerdown="start"
    @pointermove="move"
    @lostpointercapture="end"
    @keydown.self="keyboard"
    v-html="svg"
  ></div>
  <div class="cube-controls">
    <p id="cube-instructions" class="tiny muted">
      Drag or use the arrow keys to rotate. Use Diagram to view the highlighted
      slice in 2D.
    </p>
    <button type="button" @click="rotation = { ...defaultCubeRotation }">
      Reset rotation
    </button>
  </div>
</template>
