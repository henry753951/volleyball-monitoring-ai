<script setup lang="ts">
import type { Side } from '~/utils/stageHighlights'

/** How fast a serve or an attack was: it runs up to the figure and stays until everybody has read it. */
defineProps<{
  what: string
  kmh: number
  who: string | null
  side: Side | null
  right: boolean
}>()
</script>

<template>
  <div class="speed" :class="[side, { right }]">
    <p>
      <b data-copy>{{ what }}</b
      ><span v-if="who" data-copy>{{ who }}</span>
    </p>
    <div class="speed__figure">
      <strong data-copy><BitsCountUp :to="kmh" :delay="0.12" :duration="0.75" /></strong>
      <small data-copy>km/h</small>
    </div>
    <em data-copy>3D 球路預測</em>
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
  animation: open 0.4s cubic-bezier(0.2, 0, 0, 1) both;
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
/* A solid figure seen from the side: the depth is in the shadows, the turn in the animation. */
.speed__figure {
  --edge: color-mix(in srgb, var(--kit) 70%, #000);
  display: flex;
  align-items: baseline;
  gap: 22px;
  transform: rotateY(18deg) rotateX(4deg);
  transform-origin: 0 100%;
  animation: turn 0.9s cubic-bezier(0.16, 1, 0.3, 1) both;
  text-shadow:
    1px 1px 0 var(--edge),
    2px 1px 0 var(--edge),
    4px 2px 0 var(--edge),
    6px 3px 0 var(--edge),
    8px 4px 0 var(--edge),
    9px 5px 0 var(--edge),
    16px 14px 22px #000b;
}
.right .speed__figure {
  transform: rotateY(-18deg) rotateX(4deg);
  transform-origin: 100% 100%;
  animation-name: turn-right;
}
.speed__figure strong {
  font-size: 150px;
  font-stretch: 96%;
  font-weight: 880;
  letter-spacing: -0.02em;
  line-height: 0.95;
}
.speed__figure small {
  font-size: 48px;
  font-weight: 800;
}
.speed em {
  display: inline-block;
  margin-top: 14px;
  padding: 0 12px;
  background: #0b0d10b3;
  color: #d5dbe2;
  font-size: 20px;
  font-style: normal;
  line-height: 30px;
}
@keyframes open {
  from {
    clip-path: inset(0 100% 0 0);
  }
  to {
    clip-path: inset(0);
  }
}
@keyframes turn {
  from {
    opacity: 0;
    transform: translateX(-200px) rotateY(82deg) rotateX(4deg);
  }
}
@keyframes turn-right {
  from {
    opacity: 0;
    transform: translateX(200px) rotateY(-82deg) rotateX(4deg);
  }
}
</style>
