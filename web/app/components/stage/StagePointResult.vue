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
// When the corner score is visible, its clock already owns the hold.
useStageGate().busy(() => shown.value && !props.scoreboard)
const timer = setTimeout(() => (shown.value = false), POINT_RESULT_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div v-if="shown" class="finish" :class="winner" :style="{ '--hold': POINT_RESULT_MS + 'ms' }">
    <div class="finish__wash" :style="{ maskImage: safeArea }">
      <div aria-hidden="true" class="rush" :class="{ reverse: left !== winner }" />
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
.finish__wash {
  position: absolute;
  inset: 0;
  mask-composite: intersect;
}
.rush {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 47% 25% at left bottom,
    color-mix(in srgb, var(--kit) 49%, transparent),
    transparent
  );
  animation: wash var(--hold) both;
}
.rush.reverse {
  transform: scaleX(-1);
}
@keyframes wash {
  0%,
  100% {
    opacity: 0;
  }
  22% {
    opacity: 1;
  }
  72% {
    opacity: 0.64;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rush {
    display: none;
  }
}
</style>
