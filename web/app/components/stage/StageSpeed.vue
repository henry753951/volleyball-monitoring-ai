<script setup lang="ts">
import { BOARD } from '~/lib/stageMotion'
import type { Side } from '~/utils/stageHighlights'

/** How fast a serve or an attack was: it runs up to the figure and stays until everybody has read it. */
defineProps<{
  figureOnly?: boolean
  what: string
  kmh: number
  who: string | null
  side: Side | null
  right: boolean
}>()
</script>

<template>
  <div class="speed" :class="[side, { right, attack: what === '殺球' }]">
    <p v-if="!figureOnly">
      <b data-copy>{{ what }}</b
      ><span v-if="who" data-copy>{{ who }}</span>
    </p>
    <div class="speed__figure">
      <strong data-copy :style="{ minWidth: String(kmh).length + 'ch' }">
        <BitsCountUp :to="kmh" :delay="BOARD.inDelay" :duration="BOARD.count" />
      </strong>
      <small data-copy>km/h</small>
    </div>
  </div>
</template>

<style scoped>
.speed {
  --kit: #8f99a6;
  --kit-ink: #fff;
  color: #fff;
  perspective: 1100px;
}
.speed.right {
  text-align: right;
}
.speed.right p {
  margin-left: auto;
}
.speed.right .speed__figure {
  justify-content: flex-end;
}
.speed.home {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
}
.speed.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.speed p {
  width: fit-content;
  display: flex;
  align-items: center;
  margin: 0;
  font-size: 30px;
  line-height: 46px;
  animation: open var(--plate) both;
}
.speed p b {
  padding: 0 22px;
  background: var(--kit);
  color: var(--kit-ink);
  font-weight: 760;
}
.speed p span {
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 22px;
  background: #0b0d10;
  font-weight: 640;
}
/* The count occupies its final width from the start, including the units. */
.speed__figure {
  --edge: color-mix(in srgb, var(--kit) 70%, #000);
  display: flex;
  align-items: baseline;
  gap: 22px;
  transform: rotateY(18deg) rotateX(4deg);
  transform-origin: 0 100%;
  animation: settle var(--plate) both;
  text-shadow:
    1px 1px 0 var(--edge),
    2px 1px 0 var(--edge),
    4px 2px 0 var(--edge),
    6px 3px 0 var(--edge),
    8px 4px 0 var(--edge),
    9px 5px 0 var(--edge),
    11px 7px #070e20;
  paint-order: stroke fill;
  -webkit-text-stroke: 5px #070e20;
}
.right .speed__figure {
  transform: rotateY(-18deg) rotateX(4deg);
  transform-origin: 100% 100%;
}
.speed__figure strong {
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 150px;
  font-stretch: 96%;
  font-weight: 880;
  letter-spacing: -0.02em;
  line-height: 0.95;
}
.attack .speed__figure strong {
  font-size: 118px;
}
.attack .speed__figure small {
  font-size: 38px;
}
.speed__figure small {
  font-size: 48px;
  font-weight: 800;
}
@keyframes open {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes settle {
  from {
    opacity: 0;
    scale: 0.96;
  }
}
</style>
