<script setup lang="ts">
import type { StageRoute } from '~/utils/stagePresentation'

const props = withDefaults(
  defineProps<{ routes: StageRoute[]; color: string; duration?: number; delay?: number }>(),
  { duration: 0.7, delay: 0 },
)
const WIDTH = 900
const HEIGHT = 450
const MARGIN = 90
const px = (value: number) => MARGIN + value * WIDTH
const py = (value: number) => MARGIN + value * HEIGHT
/** Every hit is drawn from left to right, so both halves of a match can be compared. */
const paths = computed(() =>
  props.routes.map((route, index) => {
    const turn = route.start.x > 0.5
    const start = turn ? { x: 1 - route.start.x, y: 1 - route.start.y } : route.start
    const end = turn ? { x: 1 - route.end.x, y: 1 - route.end.y } : route.end
    const lift = 40 + Math.abs(end.x - start.x) * 90
    return {
      key: index,
      won: route.won,
      end: { x: px(end.x), y: py(end.y) },
      d: `M${px(start.x)} ${py(start.y)} Q${(px(start.x) + px(end.x)) / 2} ${(py(start.y) + py(end.y)) / 2 - lift} ${px(end.x)} ${py(end.y)}`,
      wait: `${props.delay + index * Math.min(0.12, 1.6 / Math.max(1, props.routes.length))}s`,
    }
  }),
)
</script>

<template>
  <svg
    class="stage-court"
    :viewBox="`0 0 ${WIDTH + MARGIN * 2} ${HEIGHT + MARGIN * 2}`"
    :style="{ '--hit': color, '--time': `${duration}s` }"
    aria-hidden="true"
  >
    <rect :x="MARGIN" :y="MARGIN" :width="WIDTH" :height="HEIGHT" class="floor" />
    <path class="line" :d="`M${px(1 / 3)} ${py(0)}V${py(1)}M${px(2 / 3)} ${py(0)}V${py(1)}`" />
    <path class="net" :d="`M${px(0.5)} ${py(-0.06)}V${py(1.06)}`" />
    <g v-for="path in paths" :key="path.key" :class="{ won: path.won }">
      <path class="route" pathLength="1" :d="path.d" :style="{ animationDelay: path.wait }" />
      <circle
        class="landing"
        :cx="path.end.x"
        :cy="path.end.y"
        r="9"
        :style="{ animationDelay: path.wait }"
      />
    </g>
  </svg>
</template>

<style scoped>
.stage-court {
  width: 100%;
  height: 100%;
}
.floor {
  fill: #ffffff0d;
  stroke: #ffffffb3;
  stroke-width: 4;
}
.line {
  fill: none;
  stroke: #ffffff59;
  stroke-width: 3;
}
.net {
  stroke: #fff;
  stroke-width: 6;
}
.route {
  fill: none;
  stroke: #ffffff66;
  stroke-width: 4;
  stroke-linecap: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw var(--time) cubic-bezier(0.3, 0, 0.2, 1) forwards;
}
.won .route {
  stroke: var(--hit);
  stroke-width: 7;
}
.landing {
  fill: #ffffff80;
  opacity: 0;
  animation: land 0.35s ease-out forwards;
  animation-delay: 0s;
  transform-box: fill-box;
  transform-origin: center;
}
.won .landing {
  fill: #ffd60a;
}
@keyframes draw {
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes land {
  from {
    opacity: 0;
    transform: scale(3);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .route,
  .landing {
    animation-duration: 1ms;
  }
}
</style>
