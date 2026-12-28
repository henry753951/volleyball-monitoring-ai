<script setup lang="ts">
import { BOARD } from '~/lib/stageMotion'
import type { Side } from '~/utils/stageHighlights'

/** Calls a hit where it happens: a short reveal beside the contact and a shock ring. */
defineProps<{
  inline?: boolean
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
  stacked?: boolean
}>()
</script>

<template>
  <div
    class="call"
    :class="[
      side,
      {
        inline,
        featured,
        attack: what === '殺球',
        wall: what === '攔網',
        lift: what.startsWith('舉球'),
        serve: what === '發球',
      },
    ]"
  >
    <div
      v-if="!inline"
      class="impact"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
    >
      <svg v-if="hard && what === '殺球'" viewBox="-84 -84 168 168" class="burst">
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
      <svg v-else-if="hard" class="guard" viewBox="-48 -48 96 96">
        <path fill="var(--kit)" d="M-42 37 -41 -35 -35 -44 -35 30ZM35 31 35 -42 41 -36 42 39Z" />
        <path fill="white" d="M-31 22 -30 -30 -27 -22 -27 17ZM27 17 27 -22 30 -30 31 22Z" />
      </svg>
      <i v-else class="call__ring" />
    </div>

    <div
      v-if="place || inline"
      class="call__block"
      :class="{ stacked }"
      :style="{
        left: place ? place.x + 'px' : undefined,
        top: place ? place.y + 'px' : undefined,
        width: place ? place.width + 'px' : undefined,
        height: place ? place.height + 'px' : undefined,
        '--word-size': (size ?? 32) + 'px',
      }"
    >
      <div class="lettering">
        <svg class="ink" viewBox="0 0 160 60" preserveAspectRatio="none" aria-hidden="true">
          <template v-if="what === '殺球'">
            <path
              fill="var(--kit)"
              d="M0 42 39 28 15 28 80 18 57 18 152 3 135 15 160 12 143 26 158 24 110 46 123 40 31 59 48 52 4 56 27 44Z"
            />
            <path fill="white" d="M3 26 65 13 40 21ZM68 53 154 31 124 43ZM114 10 149 0 143 4Z" />
          </template>
          <template v-else-if="what === '攔網'">
            <path
              fill="var(--kit)"
              d="M4 54 8 15 14 51 17 4 29 19 38 7 46 18 105 12 115 3 122 17 137 4 137 23 149 11 145 47 155 26 151 56 106 51 115 57Z"
            />
            <path fill="white" d="M2 43 1 19 5 35ZM152 33 159 10 158 21ZM20 54 138 55 62 60Z" />
          </template>
          <path
            v-else-if="what === '發球'"
            fill="var(--kit)"
            d="M0 40 54 23 25 26 158 5 128 19 149 18 114 39 154 35 14 56 42 40Z"
          />
          <path
            v-else
            fill="var(--kit)"
            :d="
              what.startsWith('舉球')
                ? 'M4 50Q82 62 156 30Q99 67 4 50Z'
                : 'M6 52Q42 42 153 50L55 55 69 52Z'
            "
          />
        </svg>
        <strong data-copy>{{ what }}</strong>
      </div>
      <b v-if="kmh"
        ><span class="digits" :style="{ minWidth: String(kmh).length + 'ch' }"
          ><BitsCountUp :to="kmh" trigger="load" :duration="BOARD.in" /></span
        ><small>km/h</small></b
      >
      <span v-if="who" class="credit" data-copy>{{ who }}</span>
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
  width: 138px;
  height: 138px;
  margin: -69px;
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

.call.inline,
.inline .call__block {
  position: relative;
}
.inline .call__block {
  padding: 12px 18px;
}
.call:not(.featured) .impact {
  scale: 0.72;
}
.call__block {
  position: absolute;
  display: flex;
  gap: 9px;
  align-items: center;
  justify-content: center;
  color: white;
  font-weight: 900;
  line-height: 1;
  white-space: nowrap;
  paint-order: stroke fill;
  -webkit-text-stroke: 5px #070c1b;
  text-shadow: 2px 3px #070c1b;
}
.lettering {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 9px;
  max-width: 100%;
  transform: rotate(-3deg);
}
.ink {
  position: absolute;
  width: 100%;
  height: 132%;
  left: 0;
  top: -16%;
  filter: drop-shadow(1px 2px 0 #080c16);
  transform-origin: left;
  animation: draw var(--plate) both;
}
.call__block strong {
  position: relative;
  font-size: var(--word-size);
  font-weight: 950;
  transform-origin: center bottom;
  animation: bounce var(--board-in) both;
}
.credit {
  position: relative;
  font-size: 23px;
  font-style: italic;
  animation: trail var(--board-in) var(--board-step) both;
}
.attack strong,
.serve strong,
.wall strong {
  -webkit-text-stroke-width: 7px;
  text-shadow:
    2px 3px #070c1b,
    4px 5px #070c1b;
}
.featured strong {
  color: #fff5bf;
  text-shadow:
    2px 3px #070c1b,
    4px 6px #070c1b,
    6px 8px var(--kit);
}
.attack .lettering {
  transform: rotate(-6deg) skewX(-10deg);
}
.attack strong,
.serve strong {
  animation: strike var(--focus) both;
}
.wall .lettering {
  transform: rotate(2deg);
}
.wall strong {
  animation: stop var(--plate) both;
}
.wall .ink {
  transform-origin: bottom;
  animation: brace var(--plate) both;
}
.lift strong {
  animation: rise var(--plate) both;
}
.serve .lettering {
  transform: skewX(-11deg);
}
.call__block.stacked {
  padding-bottom: 31px;
}
.stacked .credit {
  position: absolute;
  bottom: 4px;
  max-width: 100%;
  text-align: center;
}
.credit {
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 4px 6px 6px;
  line-height: 1.15;
}
.digits {
  text-align: right;
}
.call__block b {
  position: relative;
  font-variant-numeric: tabular-nums;
  text-shadow:
    2px 3px #070c1b,
    3px 4px #070c1b;
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 45px;
  color: #ffdf59;
  font-weight: 950;
  transform: skewX(-10deg) rotate(-4deg);
  animation: trail var(--board-in) both;
}
.call__block small {
  font-size: 22px;
  color: white;
}
.call-leave-active .call__block {
  animation: close var(--plate-out) both;
}
@keyframes ring {
  from {
    transform: scale(0.3);
  }
  to {
    opacity: 0;
    transform: scale(1.45);
    border-width: 1px;
  }
}
@keyframes draw {
  from {
    transform: scale(0.1, 0.3);
  }
  48% {
    transform: scale(1.03, 1.12);
  }
  to {
    transform: none;
  }
}
@keyframes burst {
  from {
    transform: scale(0.38) rotate(-10deg);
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
@keyframes strike {
  from {
    transform: translate(-12%, -14%) skewX(-18deg) scale(0.52);
  }
  27%,
  38% {
    transform: scale(1.06, 1.12);
  }
  55% {
    transform: scale(1, 0.93);
  }
  to {
    transform: none;
  }
}
@keyframes stop {
  from {
    transform: scale(0.86, 0.26);
  }
  32% {
    transform: scale(0.96, 1.12);
  }
  56% {
    transform: scale(1.03, 0.94);
  }
  to {
    transform: none;
  }
}
@keyframes brace {
  from {
    transform: scaleY(0.05);
  }
}
@keyframes rise {
  from {
    transform: translateY(28%) scale(0.78);
  }
  47% {
    transform: translateY(-13%) rotate(-4deg);
  }
  to {
    transform: none;
  }
}
@keyframes bounce {
  from {
    transform: scale(1, 0.5);
  }
  40% {
    transform: scale(0.94, 1.1);
  }
  to {
    transform: none;
  }
}
@keyframes trail {
  from {
    translate: -10px 4px;
    opacity: 0;
  }
  66% {
    translate: 2px 0;
    opacity: 1;
  }
  to {
    translate: 0;
  }
}
@keyframes close {
  to {
    transform: scale(0.9, 0.75);
  }
}
@media (prefers-reduced-motion: reduce) {
  .call .call__block,
  .call .call__block * {
    animation: none;
  }
  .impact {
    display: none;
  }
}
</style>
