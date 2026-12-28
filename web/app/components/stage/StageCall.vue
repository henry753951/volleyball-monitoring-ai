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
        attack: what === '殺球',
        wall: what === '攔網',
        lift: what.startsWith('舉球'),
        serve: what === '發球',
      },
    ]"
  >
    <i class="call__ring" :class="{ hard }" :style="{ left: `${at.x}px`, top: `${at.y}px` }" />
    <div
      v-if="place"
      class="call__block"
      :class="{ flip: place.x + place.width / 2 > at.x }"
      :style="{
        left: `${place.x}px`,
        top: `${place.y}px`,
        width: `${place.width}px`,
        height: `${place.height}px`,
      }"
    >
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
  font-size: 30px;
  animation: push var(--board-in) both;
}
.call__block > span {
  min-width: 0;
  text-overflow: ellipsis;
  overflow: hidden;
  animation: rise var(--board-in) var(--board-step) both;
}
.call__block b {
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
.attack .call__block strong {
  animation-name: strike;
}
.lift .call__block strong {
  animation-name: rise;
}
.wall .call__block strong {
  animation-name: stop;
}
.wall .call__block:before {
  background: linear-gradient(to right, var(--kit) 36%, transparent 36% 60%, var(--kit) 60%);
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
@keyframes strike {
  from {
    transform: translate(var(--from), -12px) skewX(-14deg);
  }
  55% {
    transform: translateY(2px) skewX(-5deg);
  }
  to {
    transform: none;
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
  .call .call__block:after,
  .call .call__block strong,
  .call .call__block span {
    animation: none;
  }
  .call__ring {
    display: none;
  }
}
</style>
