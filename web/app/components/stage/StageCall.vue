<script setup lang="ts">
import type { Side } from '~/utils/stageHighlights'

/** Calls a hit where it happens: a solid block that swings out of the picture, and a shock ring. */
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
  <div class="call" :class="side">
    <i class="call__ring" :class="{ hard }" :style="{ left: `${at.x}px`, top: `${at.y}px` }" />
    <div
      v-if="place"
      class="call__block"
      :class="{ flip: place.x + place.width / 2 > at.x }"
      :style="{ left: `${place.x}px`, top: `${place.y}px`, height: `${place.height}px` }"
    >
      <strong data-copy>{{ what }}</strong
      ><span v-if="who" data-copy>{{ who }}</span
      ><b v-if="kmh"><BitsCountUp :to="kmh" :duration="0.45" /><small>km/h</small></b>
    </div>
  </div>
</template>

<style scoped>
.call {
  --kit: #8f99a6;
  --kit-ink: #fff;
  position: absolute;
  inset: 0;
  perspective: 1400px;
  pointer-events: none;
}
.call.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.call.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.call__ring {
  position: absolute;
  width: 96px;
  height: 96px;
  box-sizing: border-box;
  margin: -48px 0 0 -48px;
  border: 7px solid var(--kit);
  border-radius: 50%;
  animation: ring 0.45s cubic-bezier(0.1, 0.7, 0.2, 1) both;
}
.call__ring.hard {
  width: 140px;
  height: 140px;
  margin: -70px 0 0 -70px;
}
/* The side of the block is a stack of shadows; only the block as a whole moves. */
.call__block {
  --edge: color-mix(in srgb, var(--kit) 52%, #000);
  position: absolute;
  display: flex;
  align-items: center;
  gap: 14px;
  box-sizing: border-box;
  padding: 0 20px;
  background: var(--kit);
  box-shadow:
    1px 1px 0 var(--edge),
    2px 2px 0 var(--edge),
    3px 3px 0 var(--edge),
    4px 4px 0 var(--edge),
    5px 5px 0 var(--edge),
    6px 6px 0 var(--edge),
    12px 16px 22px #0008;
  color: var(--kit-ink);
  transform: rotateX(8deg) rotateY(-16deg);
  transform-origin: 0 100%;
  animation: slam 0.42s cubic-bezier(0.16, 1.5, 0.4, 1) both;
  white-space: nowrap;
}
.call__block.flip {
  transform: rotateX(8deg) rotateY(16deg);
  transform-origin: 100% 100%;
  animation-name: slam-flip;
}
.call__block strong {
  font-size: 50px;
  font-weight: 840;
  line-height: 1;
}
.call__block > span {
  font-size: 28px;
  font-weight: 660;
}
.call__block b {
  align-self: stretch;
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-right: -20px;
  padding: 0 18px;
  background: #0b0d10;
  color: #fff;
  font-size: 50px;
  font-weight: 840;
  line-height: 74px;
}
.call__block small {
  font-size: 24px;
  font-weight: 700;
}
@keyframes ring {
  from {
    opacity: 1;
    transform: scale(0.1);
  }
  to {
    border-width: 1px;
    opacity: 0;
    transform: scale(1.5);
  }
}
@keyframes slam {
  from {
    opacity: 0;
    transform: translateZ(240px) rotateX(-46deg) rotateY(40deg);
  }
}
@keyframes slam-flip {
  from {
    opacity: 0;
    transform: translateZ(240px) rotateX(-46deg) rotateY(-40deg);
  }
}
</style>
