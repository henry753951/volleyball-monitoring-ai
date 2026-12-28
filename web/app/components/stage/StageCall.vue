<script setup lang="ts">
import { BOARD } from '~/lib/stageMotion'
import type { Side } from '~/utils/stageHighlights'

/** Calls a hit where it happens: a short reveal beside the contact and a shock ring. */
defineProps<{
  what: string
  who: string | null
  side: Side | null
  /** Where the ball was hit, in pixels of the stage. */
  at: { x: number; y: number }
  /** The free place that was found for the word; without a word only the hit itself is shown. */
  place: { x: number; y: number; width: number; height: number } | null
  /** An attack or a block hits harder than a serve. */
  hard: boolean
  /** A decisive attack or the two sides of a spike against a block. */
  featured?: boolean
  size?: number
  /** How fast an attack was; a serve has its own large figure. */
  kmh?: number | null
}>()
</script>

<template>
  <div
    class="call"
    :class="[
      side,
      {
        featured,
        attack: what === '殺球',
        wall: what === '攔網',
        lift: what.startsWith('舉球'),
        serve: what === '發球',
      },
    ]"
  >
    <div class="impact" :style="{ left: `${at.x}px`, top: `${at.y}px` }" aria-hidden="true">
      <svg v-if="featured && what === '殺球'" viewBox="-84 -84 168 168" class="burst">
        <!-- Keep the ball visible through the centre of the impact. -->
        <path
          fill="var(--kit)"
          d="M-19 -9 -79 -43 -32 -10 -63 -15 -24 0ZM-3 -21 14 -71 6 -19ZM19 -10 76 -32 31 -6 49 -7 22 0ZM15 14 55 60 9 21ZM-18 10 -70 43 -24 20 -39 23Z"
        />
        <path
          fill="white"
          d="M-22 -6 -72 -29 -24 -1ZM-12 -17 -33 -62 -8 -20ZM9 -18 47 -56 14 -14ZM20 -6 80 -24 26 0ZM18 8 52 25 22 7ZM-3 22 -21 69 -9 19ZM-17 14 -58 36 -19 9Z"
        />
      </svg>
      <svg v-else-if="featured" class="guard" viewBox="-48 -48 96 96">
        <path fill="var(--kit)" d="M-42 37 -41 -35 -35 -44 -35 30ZM35 31 35 -42 41 -36 42 39Z" />
        <path fill="white" d="M-31 22 -30 -30 -27 -22 -27 17ZM27 17 27 -22 30 -30 31 22Z" />
      </svg>
      <i v-else class="call__ring" :class="{ hard }" />
    </div>
    <div
      v-if="place"
      class="call__block"
      :class="{ flip: place.x + place.width / 2 > at.x }"
      :style="{
        left: `${place.x}px`,
        top: `${place.y}px`,
        width: `${place.width}px`,
        height: `${place.height}px`,
        '--word-size': `${size ?? 30}px`,
      }"
    >
      <svg
        v-if="hard"
        class="ink"
        viewBox="0 0 154 48"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <template v-if="what === '殺球'">
          <path
            fill="var(--kit)"
            d="M0 15 133 0 109 6 154 2 140 37 149 35 107 44 118 40 0 48 21 38Z"
          />
          <path
            fill="#0b0d16"
            d="M1 28 26 14 4 15 122 5 114 9 151 6 143 18 154 14 139 35 16 45 4 44 15 33Z"
          />
          <path fill="var(--kit)" d="M0 19 85 9 61 32 94 29 0 43 13 35 0 36 35 26Z" />
          <path fill="white" d="M7 11 87 3 48 9ZM54 43 144 35 107 41Z" />
        </template>
        <template v-else>
          <path fill="var(--kit)" d="M2 0H151V46H2ZM0 48V5L4 48Z" />
          <path fill="#0b0d16" d="M5 3H148V40L5 44Z" />
          <path fill="var(--kit)" d="M7 42V14L16 6V42ZM21 42V10L26 6V42ZM31 42V12L34 7V42Z" />
          <path fill="white" d="M8 0H121L14 4ZM146 48H95L146 45Z" />
        </template>
      </svg>
      <strong data-copy>{{ what }}</strong
      ><span v-if="who" data-copy>{{ who }}</span
      ><b v-if="kmh"><BitsCountUp :to="kmh" :duration="BOARD.count" /><small>km/h</small></b>
    </div>
  </div>
</template>

<style scoped>
.call {
  --kit: var(--hit-block);
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.call.home {
  --kit: var(--home);
}
.call.away {
  --kit: var(--away);
}
.impact {
  position: absolute;
}
.burst,
.guard {
  position: absolute;
  width: 168px;
  height: 168px;
  margin: -84px;
  filter: drop-shadow(1px 2px 0 #060811ad);
  animation: burst var(--focus) both;
}
.burst {
  width: 200px;
  height: 200px;
  margin: -100px;
}
.guard {
  width: 96px;
  height: 96px;
  margin: -48px;
  animation-name: guard;
}
.call__ring {
  position: absolute;
  width: 62px;
  height: 62px;
  margin: -31px 0 0 -31px;
  border: 4px solid var(--kit);
  border-radius: 50%;
  animation: ring var(--board-in) both;
  box-shadow: 0 0 0 1px #ffffff8c;
}
.call__ring.hard {
  width: 86px;
  height: 86px;
  margin: -43px 0 0 -43px;
}
.call__block {
  position: absolute;
  display: flex;
  gap: 9px;
  padding: 0 10px 0 14px;
  align-items: center;
  justify-content: center;
  background: linear-gradient(105deg, rgb(8 12 18 / 96%), rgb(8 12 18 / 79%));
  color: white;
  font-size: 24px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  border-radius: 3px;
  box-shadow: 0 2px 7px #0004;
  --from: 14px;
  transform-origin: right center;
  animation: open-left var(--board-in) both;
}
.call__block.flip {
  --from: -14px;
  transform-origin: left center;
  animation-name: open-right;
}
.call__block:before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 6px;
  background: var(--kit);
}
.call__block:after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 3px;
  transform-origin: right;
  background: var(--kit);
  animation: trace var(--focus) both;
}
.call__block.flip:after {
  transform-origin: left;
}
.call__block strong {
  flex: none;
  font-weight: 820;
  font-size: var(--word-size);
  animation: push var(--board-in) both;
}
.call__block > span {
  position: relative;
  min-width: 0;
  text-overflow: ellipsis;
  overflow: hidden;
  animation: rise var(--board-in) var(--board-step) both;
}
.call__block b {
  position: relative;
  flex: none;
  font-size: 27px;
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}
.call__block small {
  font-size: 18px;
}
.attack .call__block,
.wall .call__block {
  background: none;
  box-shadow: none;
  gap: 5px;
  padding: 0 10px;
  font-size: 22px;
  font-weight: 800;
  overflow: clip;
  text-shadow: 1px 2px 1px #000;
}
.ink {
  position: absolute;
  inset: 11% 0;
  width: 100%;
  height: 78%;
  animation: cut var(--board-in) both;
}
.wall .ink {
  animation-name: brace;
}
.call__block:has(.ink)::before,
.call__block:has(.ink)::after {
  content: none;
}
.attack .call__block strong,
.wall .call__block strong {
  position: relative;
  font-weight: 950;
  letter-spacing: -1px;
  -webkit-text-stroke: 0.6px currentColor;
  text-shadow:
    2px 3px #080b14,
    3px 4px var(--kit);
}
.attack .call__block strong {
  animation: strike var(--focus) both;
  transform: skewX(-12deg) rotate(-5deg);
}
.featured .call__block:after {
  content: '';
  inset: 0;
  width: 100%;
  height: auto;
  background: linear-gradient(114deg, transparent 43%, #ffffff91 50%, transparent 50.5%) 100% 0 /
    300% 100%;
  animation: glint var(--focus) var(--board-delay) both;
}
.lift .call__block strong {
  animation-name: rise;
}
.wall .call__block strong {
  animation-name: stop;
}
.serve .call__block strong {
  animation-name: push;
}
.call-leave-active .call__block {
  animation: close var(--plate-out) both;
}
@keyframes ring {
  from {
    opacity: 0.96;
    transform: scale(0.34);
  }
  to {
    opacity: 0;
    transform: scale(1.3);
    border-width: 1px;
  }
}
@keyframes open-left {
  from {
    clip-path: inset(0 0 0 98%);
  }
  65%,
  to {
    clip-path: inset(0);
  }
}
@keyframes open-right {
  from {
    clip-path: inset(0 98% 0 0);
  }
  65%,
  to {
    clip-path: inset(0);
  }
}
@keyframes trace {
  from {
    transform: scaleX(0);
  }
  44% {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0.23);
  }
}
@keyframes push {
  from {
    transform: translateX(var(--from));
  }
  62% {
    transform: translateX(calc(var(--from) * -0.12));
  }
  to {
    transform: none;
  }
}
@keyframes burst {
  from {
    transform: scale(0.44) rotate(-10deg);
  }
  20%,
  34% {
    transform: scale(0.91);
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: scale(1.1) rotate(4deg);
  }
}
@keyframes guard {
  from {
    transform: scaleY(0.2) translateY(40px);
  }
  20%,
  36% {
    transform: scaleY(1);
    opacity: 1;
  }
  to {
    transform: scaleX(1.17) translateY(-15px);
    opacity: 0;
  }
}
@keyframes cut {
  from {
    transform: scale(0.58, 0.14);
  }
  44% {
    transform: scaleY(1.1);
  }
  to {
    transform: none;
  }
}
@keyframes brace {
  from {
    transform: translateY(95%);
  }
  45% {
    transform: translateY(-6%);
  }
  to {
    transform: none;
  }
}
@keyframes glint {
  from {
    background-position: 100% 0;
  }
  to {
    background-position: 0 0;
  }
}
@keyframes strike {
  from {
    transform: translate(calc(var(--from) * 0.65), -10px) skewX(-24deg) scale(0.58);
  }
  23%,
  39% {
    transform: translateY(1px) skewX(-14deg) rotate(-6deg) scale(1.08);
  }
  to {
    transform: skewX(-12deg) rotate(-5deg);
  }
}
@keyframes rise {
  from {
    transform: translateY(14px);
    opacity: 0.35;
  }
  68% {
    transform: translateY(-2px);
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes stop {
  from {
    transform: translateY(8px) scaleY(0.58);
  }
  48% {
    transform: scaleY(1.09);
  }
  65% {
    transform: scaleY(0.95);
  }
  to {
    transform: none;
  }
}
@keyframes close {
  to {
    clip-path: inset(47% 0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .call .call__block,
  .call .ink,
  .call .call__block:after,
  .call .call__block strong,
  .call .call__block span {
    animation: none;
  }
  .impact,
  .featured .call__block:after {
    display: none;
  }
}
</style>
