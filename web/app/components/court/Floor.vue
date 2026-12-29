<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CanonicalCourtPoint } from '~/utils/court/courtFloor'
import {
  COURT_LENGTH,
  COURT_WIDTH,
  courtFloorPoint,
  courtFloorViewBox,
  type CourtOrientation,
} from '~/utils/court/courtFloor'

/**
 * The one flat court. It fills its box, keeps its proportions and draws floor, lines, net and team
 * names. What happens on it goes into the default slot as SVG:
 *
 *   <CourtFloor v-slot="{ point, px }">
 *     <circle :cx="point(hit).x" :cy="point(hit).y" :r="px(6)" />
 *   </CourtFloor>
 *
 * `point` takes canonical 0..1 positions and does not clamp them; `px` turns screen pixels into
 * drawing units, so labels keep their size on a small and on a large court.
 */
const props = withDefaults(
  defineProps<{
    orientation?: CourtOrientation
    leftTeam?: string
    rightTeam?: string
    /** CSS colours of the kits on the left and on the right of the picture. */
    leftColor?: string
    rightColor?: string
    label?: string
    /** Draws the lines once when the court appears. */
    draw?: boolean
  }>(),
  {
    orientation: 'horizontal',
    leftColor: 'var(--home)',
    rightColor: 'var(--away)',
    label: '球場',
    draw: false,
  },
)

const box = ref<HTMLElement | null>(null)
/** Screen pixels to one drawing unit. */
const scale = ref(0.2)
const view = computed(() => courtFloorViewBox(props.orientation))
const upright = computed(() => props.orientation === 'upright')
const width = computed(() => (upright.value ? COURT_WIDTH : COURT_LENGTH))
const height = computed(() => (upright.value ? COURT_LENGTH : COURT_WIDTH))
const lines = computed(() =>
  [1 / 3, 1 / 2, 2 / 3].map(x => {
    const a = courtFloorPoint({ x, y: 0 }, props.orientation)
    const b = courtFloorPoint({ x, y: 1 }, props.orientation)
    // The net is wider than the court.
    const over = x === 1 / 2 ? 40 : 0
    return upright.value
      ? { net: over > 0, x1: a.x - over, y1: a.y, x2: b.x + over, y2: b.y }
      : { net: over > 0, x1: a.x, y1: a.y - over, x2: b.x, y2: b.y + over }
  }),
)

const point = (position: CanonicalCourtPoint) => courtFloorPoint(position, props.orientation)
const px = (pixels: number) => pixels / scale.value

let observer: ResizeObserver | null = null
function measure() {
  const element = box.value
  if (!element?.clientWidth || !element.clientHeight) return
  scale.value = Math.min(
    element.clientWidth / view.value.width,
    element.clientHeight / view.value.height,
  )
}
onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined' || !box.value) return
  observer = new ResizeObserver(measure)
  observer.observe(box.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(() => props.orientation, measure)
</script>

<template>
  <div class="court-floor" :class="[`court-floor--${orientation}`, { 'court-floor--draw': draw }]">
    <div
      v-if="leftTeam || rightTeam"
      class="court-floor__names"
      :style="{ width: `${width * scale}px` }"
    >
      <span v-if="!upright" class="court-floor__team" :title="leftTeam"
        ><i :style="{ background: leftColor }" /><b>{{ leftTeam }}</b></span
      >
      <span class="court-floor__team court-floor__team--right" :title="rightTeam"
        ><i :style="{ background: rightColor }" /><b>{{ rightTeam }}</b></span
      >
    </div>
    <div ref="box" class="court-floor__box">
      <svg
        :viewBox="`${view.x} ${view.y} ${view.width} ${view.height}`"
        role="group"
        :aria-label="label"
        :style="{ '--px': `${px(1)}px` }"
      >
        <slot name="defs" />
        <rect class="court-floor__surface" x="0" y="0" :width="width" :height="height" />
        <rect
          class="court-floor__line"
          x="0"
          y="0"
          :width="width"
          :height="height"
          pathLength="1"
        />
        <line
          v-for="(line, index) in lines"
          :key="index"
          :class="line.net ? 'court-floor__net' : 'court-floor__line'"
          :x1="line.x1"
          :y1="line.y1"
          :x2="line.x2"
          :y2="line.y2"
          pathLength="1"
        />
        <slot :point="point" :px="px" :scale="scale" :width="width" :height="height" />
      </svg>
      <!-- HTML above the court, e.g. "no routes yet". -->
      <slot name="over" />
    </div>
    <div
      v-if="upright && leftTeam"
      class="court-floor__names"
      :style="{ width: `${width * scale}px` }"
    >
      <span class="court-floor__team" :title="leftTeam"
        ><i :style="{ background: leftColor }" /><b>{{ leftTeam }}</b></span
      >
    </div>
  </div>
</template>

<style scoped>
.court-floor {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--s2);
  background: var(--court-out);
  color: var(--chalk);
}
.court-floor__box {
  position: relative;
  width: 100%;
  min-height: 0;
  flex: 1;
}
.court-floor__box > svg {
  width: 100%;
  height: 100%;
  display: block;
}
/* The width comes from the court; a panel without a height gives the court its own proportions. */
.court-floor--horizontal .court-floor__box {
  aspect-ratio: 216 / 118;
}
.court-floor__names {
  max-width: 100%;
  min-height: 24px;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}
.court-floor__team {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--text-sm);
  line-height: 1.3;
}
.court-floor__team b {
  overflow: hidden;
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.court-floor__team i {
  width: 3px;
  height: 14px;
  flex: none;
}
.court-floor--horizontal .court-floor__team--right {
  flex-direction: row-reverse;
}
.court-floor--upright .court-floor__names {
  justify-content: center;
}
.court-floor__surface {
  fill: var(--court-floor);
}
.court-floor__line,
.court-floor__net {
  fill: none;
  stroke: var(--court-line);
  /* --px is one screen pixel in drawing units. */
  stroke-width: calc(1.5 * var(--px));
}
.court-floor__net {
  stroke: var(--court-net);
  stroke-width: calc(3 * var(--px));
}
@media (prefers-reduced-motion: no-preference) {
  .court-floor--draw .court-floor__line,
  .court-floor--draw .court-floor__net {
    stroke-dasharray: 1;
    animation: court-floor-draw 600ms var(--ease-move) both;
  }
  .court-floor--draw .court-floor__net {
    animation-delay: 160ms;
  }
}
@keyframes court-floor-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
</style>
