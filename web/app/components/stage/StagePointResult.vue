<script setup lang="ts">
import type { Side } from '~/utils/stage/stageHighlights'
import type { StageScore } from '~/utils/stage/stagePresentation'
import { POINT_RESULT_MS, type PointHero } from '~/utils/replay/pointPlay'

/** Tells a point once, and keeps the next picture waiting until it has been read. */
defineProps<{
  score: StageScore
  winner: Side
  left: Side
  hero: PointHero | null
  kept?: boolean
}>()
const shown = ref(true)
useStageGate().busy(() => shown.value)
const timer = setTimeout(() => (shown.value = false), POINT_RESULT_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div v-if="shown" class="finish" :style="{ '--hold': POINT_RESULT_MS + 'ms' }">
    <StagePointMoment
      :score="score"
      :winner="winner"
      :from-left="left === winner"
      :hero="hero"
      :kept="kept"
    />
  </div>
</template>

<style scoped>
.finish {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
</style>
