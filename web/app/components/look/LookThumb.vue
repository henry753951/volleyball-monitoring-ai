<script setup lang="ts">
import { computed } from 'vue'
import type { MotionScope } from '~/utils/replay/motionLayers'
import { lookReplays, type Look } from '~/utils/director/scenarios'

/** A drawing of what a look puts on the picture. It is read from the look, so it is never wrong. */
const props = defineProps<{ look: Look; scope: MotionScope }>()
const layers = computed(() => props.look.layers)
const motion = computed(() => props.look.motion)
const full = computed(() => ['figure', 'split'].includes(motion.value.view))
const cut = computed(() => (props.scope === 'annotation' ? false : motion.value.view === 'follow'))
const drawn = computed(() => props.scope !== 'annotation')
const court = computed(() =>
  props.scope === 'stage'
    ? layers.value.court
    : props.scope === 'coach' && (layers.value.map || motion.value.view === 'window'),
)
const readings = computed(() => {
  const { action, body, lift, group, phase, ballHeight } = motion.value
  return [action || body, lift, phase || group, ballHeight].filter(Boolean).length
})
const replay = computed(() =>
  props.scope === 'annotation' ? 'off' : (lookReplays(props.look, props.scope)[0] ?? 'off'),
)
/** The hitter first; the others only get marks when everyone is marked. */
const people = [
  { at: 'translate(39 14)', arms: 'M0 7 L4 2 L7 -4 M0 7 L-4 5 L-7 8', foot: [39, 44] },
  { at: 'translate(18 20)', arms: 'M0 7 L4 11 L7 9 M0 7 L-4 11 L-6 14', foot: [18, 41] },
  { at: 'translate(74 19)', arms: 'M0 7 L-4 10 L-7 8 M0 7 L4 11 L5 14', foot: [74, 40] },
] as const
const marked = (index: number) => index === 0 || motion.value.everyone
</script>

<template>
  <svg viewBox="0 0 96 54" class="look-thumb" :class="{ full }" aria-hidden="true">
    <rect class="hall" width="96" height="54" />
    <g class="picture" :class="{ cut }">
      <path class="floor" d="M17 27 H79 L97 54 H-1 Z" />
      <path class="line" :class="{ found: drawn && layers.lines }" d="M17 27 H79 L93 48 H3 Z" />
      <path class="net" d="M48 14 V48" />
      <template v-for="(person, index) in people" :key="index">
        <ellipse
          class="mark spot"
          :class="{ on: motion.projection && marked(index) }"
          :cx="person.foot[0]"
          :cy="person.foot[1]"
          rx="7"
          ry="2.2"
        />
        <g :transform="person.at" :class="['person', { shape: motion.masks && marked(index) }]">
          <circle r="2.7" cy="1" />
          <path :d="person.arms + ' M0 5 V14 M0 14 L4 19 L3 25 M0 14 L-3 19 L-5 24'" />
          <path
            class="mark bones"
            :class="{ on: motion.skeleton && marked(index) }"
            :d="person.arms + ' M0 5 V14 M0 14 L4 19 L3 25 M0 14 L-3 19 L-5 24'"
          />
          <rect
            class="mark box"
            :class="{ on: (drawn && layers.boxes) || (motion.motionBoxes && marked(index)) }"
            x="-9"
            y="-5"
            width="18"
            height="31"
          />
        </g>
      </template>
      <g class="mark trail" :class="{ on: drawn && layers.ball }">
        <path d="M86 25 Q64 -4 47 9" />
        <circle cx="47" cy="9" r="2.2" />
      </g>
      <path class="mark height" :class="{ on: motion.ballHeight }" d="M47 13 V44" />
    </g>
    <g class="mark" :class="{ on: drawn && layers.names }">
      <rect class="tag" x="25" y="2.5" width="20" height="7" rx="1.5" />
      <path class="word" d="M28 6 h2 M33 6 h9" />
    </g>
    <g class="mark" :class="{ on: court }">
      <rect class="tag" x="70" y="3" width="23" height="15" rx="1.5" />
      <path class="mini" d="M76 7 H87 L90.5 15 H72.5 Z M81.5 5.5 V15" />
    </g>
    <g class="mark" :class="{ on: readings > 0 }">
      <rect class="tag" x="3" y="3" width="17" :height="3 + readings * 3.5" rx="1.5" />
      <path
        class="word"
        :d="
          [0, 1, 2, 3]
            .slice(0, readings)
            .map(row => `M6 ${6 + row * 3.5} h${row % 2 ? 7 : 11}`)
            .join(' ')
        "
      />
    </g>
    <text class="mark speed" :class="{ on: drawn && layers.speed }" x="93" y="50">98</text>
    <g class="mark" :class="{ on: replay !== 'off' }">
      <rect
        class="again"
        x="3"
        y="42"
        :width="replay === 'orbit' ? 23 : 11"
        height="9.5"
        rx="4.7"
      />
      <path class="turn" d="M11 44.6 A3 3 0 1 0 11.4 47.6 M11.4 43.4 V45.4 H9.4" />
      <text class="mark cube" :class="{ on: replay === 'orbit' }" x="13.5" y="49.4">3D</text>
    </g>
  </svg>
</template>

<style scoped>
.look-thumb {
  width: 100%;
  display: block;
  overflow: hidden;
  border-radius: 4px;
}
.hall {
  fill: #2a313a;
}
.floor {
  fill: #59463f;
}
.full .hall {
  fill: #17202b;
}
.full .floor {
  fill: #24405e;
}
.picture {
  transform-origin: 40px 24px;
  transition: transform var(--t-slow) var(--ease-out);
}
.picture.cut {
  transform: scale(1.5);
}
.line,
.net,
.person path,
.mini,
.word,
.turn,
.trail path,
.height {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.line {
  stroke: #ffffff42;
  stroke-width: 0.8;
  transition: stroke var(--t-base);
}
.line.found {
  stroke: #6fe3ff;
  stroke-width: 1.4;
}
.net {
  stroke: #ffffff8c;
  stroke-width: 1.2;
}
.person circle {
  fill: #98a4b1;
}
.person path:not(.bones) {
  stroke: #98a4b1;
  stroke-width: 3.6;
}
.full .person circle {
  fill: #6ea8ff;
}
.full .person path:not(.bones) {
  stroke: #6ea8ff;
}
.person.shape circle {
  fill: #c99bff;
}
.person.shape path:not(.bones) {
  stroke: #c99bff;
}
.mark {
  opacity: 0;
  transition: opacity var(--t-base) var(--ease-out);
}
.mark.on {
  opacity: 1;
}
.person .bones {
  stroke: #57f0a5;
  stroke-width: 1.3;
}
.spot,
.box {
  fill: none;
  stroke: #57f0a5;
  stroke-width: 1.2;
}
.box {
  stroke: #fff;
  stroke-width: 0.9;
}
.trail path {
  stroke: var(--ball);
  stroke-width: 1.8;
}
.trail circle {
  fill: var(--ball);
}
.height {
  stroke: #fff;
  stroke-width: 0.8;
  stroke-dasharray: 1.6 2;
}
.tag {
  fill: #0b0d10d9;
}
.word {
  stroke: #fff;
  stroke-width: 1.5;
}
.mini {
  stroke: #fff;
  stroke-width: 0.9;
}
.speed {
  fill: #fff;
  font: 700 13px var(--figures);
  text-anchor: end;
}
.again {
  fill: #fff;
}
.turn {
  stroke: #0b0d10;
  stroke-width: 1.2;
}
.cube {
  fill: #0b0d10;
  font: 700 7.5px var(--figures);
}
@media (prefers-reduced-motion: reduce) {
  .picture,
  .line,
  .mark {
    transition: none;
  }
}
</style>
