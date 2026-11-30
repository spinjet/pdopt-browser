<script setup lang="ts">
import { computed } from "vue";
import {
  histogramScale,
  probabilityPercent,
  type ProbabilityHistogramData,
} from "./query-figure";

const props = defineProps<{ data: ProbabilityHistogramData; digits: number }>();
const scale = computed(() => histogramScale(props.data.states));
const probabilityTitle = computed(() =>
  props.data.distribution === "prior"
    ? "Prior probability"
    : "Posterior probability",
);
const percent = (value: number) => probabilityPercent(value, props.digits);
</script>

<template>
  <figure
    class="query-histogram"
    :class="{ 'histogram-prior': data.distribution === 'prior' }"
    :aria-label="probabilityTitle + ' histogram'"
  >
    <figcaption>{{ probabilityTitle }}</figcaption>
    <div class="histogram-body">
      <div class="histogram-ticks" aria-hidden="true">
        <span v-for="tick in [1, 0.75, 0.5, 0.25, 0]" :key="tick">{{
          percent(tick * scale)
        }}</span>
      </div>
      <div class="histogram-scroll">
        <div
          class="histogram-grid"
          :style="{ '--histogram-states': data.states.length }"
        >
          <div class="histogram-gridlines" aria-hidden="true"></div>
          <div
            v-for="(state, index) in data.states"
            :key="index"
            class="histogram-column"
          >
            <div
              class="histogram-bin"
              role="img"
              tabindex="0"
              :aria-label="
                state.label + ': ' + percent(state[data.distribution])
              "
              :title="state.label + ': ' + percent(state[data.distribution])"
            >
              <span
                class="histogram-bar"
                :style="{
                  blockSize: (state[data.distribution] / scale) * 100 + '%',
                }"
              ></span>
            </div>
            <span class="histogram-state" :title="state.label">{{
              state.label
            }}</span>
          </div>
        </div>
      </div>
    </div>
    <div class="histogram-axis">{{ data.axis }}</div>
  </figure>
</template>
