<script setup lang="ts">
import { computed } from 'vue'
import { useStageLayout } from '~/composables/useStageLayout'
import type { Side } from '~/utils/stageHighlights'
import type { StageScore } from '~/utils/stagePresentation'
import { POINT_RESULT_MS, type PointHero } from '~/utils/pointPlay'

const props = defineProps<{
  score: StageScore
  winner: Side
  left: Side
  hero: PointHero | null
  scoreboard: boolean
}>()
const shown = ref(true)
// The model can move between corners. Mask the rush in stage coordinates,
// before mirroring the artwork to the winner's side.
const { layout } = useStageLayout()
const safeArea = computed(() => {
  const gaps = []
  for (const { x, y, width, height } of layout?.placed.value.values() ?? []) {
    gaps.push(
      `radial-gradient(ellipse ${Math.ceil(width * 0.74)}px ${Math.ceil(height * 0.74)}px at ${x + width / 2}px ${y + height / 2}px, transparent 98%, black 124%)`,
    )
  }
  return gaps.join(',') || undefined
})
// When the corner score is visible, its white row already owns the hold.
useStageGate().busy(() => shown.value && !props.scoreboard)
const timer = setTimeout(() => (shown.value = false), POINT_RESULT_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div v-if="shown" class="finish" :class="winner" :style="{ '--hold': POINT_RESULT_MS + 'ms' }">
    <div class="field" :style="{ maskImage: safeArea }">
      <div aria-hidden="true" class="rush" :class="{ reverse: left !== winner }">
        <svg
          v-for="side in ['winner', 'opponent']"
          :key="side"
          :class="side"
          viewBox="0 0 480 1080"
        >
          <path
            class="sweep"
            fill="currentColor"
            d="M0 38L406 277 0 109ZM0 162L222 261 0 202ZM0 344L323 413 0 369ZM0 696L246 653 0 730ZM0 873L425 726 0 932ZM0 1011L279 859 0 1068Z"
          />
          <path
            class="streak"
            fill="#fff"
            d="M0 103L347 256 0 117ZM0 266L411 399 0 274ZM0 317L160 355 0 321ZM0 620L322 594 0 625ZM0 809L255 741 0 819ZM0 971L362 802 0 987Z"
          />
        </svg>
      </div>
    </div>
    <StagePlace v-if="!scoreboard" :places="['bottom']" :order="0" :smallest="0.72">
      <PointStrip :score="score" :winner="winner" :left="left" :hero="hero" />
    </StagePlace>
  </div>
</template>

<style scoped>
.finish {
  --kit: var(--home);
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.finish.away {
  --kit: var(--away);
}
.field {
  position: absolute;
  inset: 0;
  mask-composite: intersect;
}
.rush {
  position: absolute;
  inset: 0;
  display: flex;
  justify-content: space-between;
  background:
    radial-gradient(ellipse at center, transparent 35%, #05061252 72%, #050612a8),
    linear-gradient(90deg, color-mix(in srgb, var(--kit) 74%, transparent), transparent 28%);
  animation: frame var(--hold) both;
}
.rush.reverse {
  transform: scaleX(-1);
}
.rush svg {
  overflow: visible;
  width: 25%;
  color: var(--kit);
}
.opponent {
  transform: scale(-1);
  opacity: 0.52;
}
.rush path {
  transform-origin: 960px 540px;
}
.sweep {
  animation: sweep var(--hold) both;
}
.streak {
  animation: streak var(--hold) both;
}
@keyframes frame {
  0%,
  100% {
    opacity: 0;
  }
  12% {
    opacity: 1;
  }
  38% {
    opacity: 0.76;
  }
  84% {
    opacity: 0.65;
  }
}
@keyframes sweep {
  from {
    transform: scale(0.88);
    opacity: 0;
  }
  14% {
    transform: scale(1);
    opacity: 0.88;
  }
  76% {
    transform: scale(1.18);
    opacity: 0.72;
  }
  to {
    transform: scale(1.48);
    opacity: 0;
  }
}
@keyframes streak {
  from,
  8% {
    transform: scale(0.92);
    opacity: 0;
  }
  23% {
    transform: scale(1);
    opacity: 0.92;
  }
  70% {
    transform: scale(1.26);
    opacity: 0.58;
  }
  to {
    transform: scale(1.6);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rush {
    display: none;
  }
}
</style>
