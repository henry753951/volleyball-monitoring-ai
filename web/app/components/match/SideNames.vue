<script setup lang="ts">
import { POINT_RESULT_MS } from '~/utils/replay/pointPlay'
/** Keep the team at its end of the court, including after a change of ends. */
defineProps<{
  left: { side: 'home' | 'away'; name: string }
  right: { side: 'home' | 'away'; name: string }
  scored?: 'home' | 'away' | null
}>()
</script>

<template>
  <div class="sides">
    <div
      v-for="(team, i) in [left, right]"
      :key="i"
      class="plate"
      :class="[team.side, { right: i === 1 }]"
      :style="{ '--hold': POINT_RESULT_MS + 'ms' }"
    >
      <span>{{ team.name }}</span>
      <strong
        v-if="scored === team.side"
        class="point"
        role="status"
        :aria-label="team.name + ' 得分'"
        ><b>得分</b></strong
      >
    </div>
  </div>
</template>

<style scoped>
.sides {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  pointer-events: none;
}
.plate {
  --kit: var(--home);
  --in: -101%;
  display: flex;
  overflow: hidden;
  align-items: stretch;
  max-width: 40%;
  font-size: var(--sides, 14px);
  font-weight: 700;
  line-height: 1.35;
  white-space: nowrap;
  color: var(--home-ink, #fff);
}
.plate.away {
  --kit: var(--away);
  color: var(--away-ink, #fff);
}
.plate.right {
  flex-direction: row-reverse;
  --in: 101%;
}
.plate span {
  z-index: 1;
  background: var(--kit);
  padding: 0.2em 0.6em;
  overflow: hidden;
  text-overflow: ellipsis;
}
.point {
  position: relative;
  overflow: hidden;
  display: grid;
  place-items: center;
  min-width: 4.3em;
  color: #0b0d10;
  background: white;
  clip-path: polygon(0 0, 100% 0, 89% 100%, 0 100%);
  animation: unfold var(--hold) both;
}
.right .point {
  clip-path: polygon(0 0, 100% 0, 100% 100%, 11% 100%);
}
.point b {
  font-weight: 950;
  letter-spacing: 0.06em;
  animation: stamp var(--hold) both;
  transform: skewX(-9deg);
}
.point::after {
  content: '';
  position: absolute;
  inset: 0 0 0 auto;
  width: 0.69em;
  transform: skewX(-15deg);
  background: var(--kit);
}
.right .point::after {
  left: 0;
  right: auto;
  transform: skewX(15deg);
}
@keyframes unfold {
  0%,
  100% {
    transform: translateX(var(--in));
  }
  15%,
  83% {
    transform: translateX(0);
  }
}
@keyframes stamp {
  0%,
  9% {
    scale: 0.55;
    opacity: 0;
  }
  19% {
    scale: 1.18;
    opacity: 1;
  }
  28%,
  100% {
    scale: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .point,
  .point b {
    animation: none;
  }
}
</style>
