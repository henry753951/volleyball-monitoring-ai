<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import type { CoachMatchState, CoachRally } from '~/lib/coachDomain'
import { sidesOf, stageScore } from '~/utils/stagePresentation'
const props = defineProps<{ match: CoachMatchState['match']; rally: CoachRally }>()
const root = useTemplateRef<HTMLElement>('root')
const { width } = useElementSize(root)
const sides = computed(() => sidesOf(props.match, props.rally))
const score = computed(() => stageScore(props.match, props.rally))
const winner = computed(() =>
  props.rally.scoring_team_id === score.value?.home.team.id
    ? 'home'
    : props.rally.scoring_team_id === score.value?.away.team.id
      ? 'away'
      : null,
)
</script>
<template>
  <div ref="root" class="result">
    <div
      v-if="winner && sides && score"
      class="bar"
      :style="{ transform: 'translateX(-50%) scale(' + Math.min(0.7, (width * 0.93) / 1027) + ')' }"
    >
      <PointStrip :score="score" :winner="winner" :left="sides.left.side" />
    </div>
  </div>
</template>
<style scoped>
.result {
  position: absolute;
  pointer-events: none;
  overflow: hidden;
  z-index: 4;
}
.bar {
  position: absolute;
  bottom: 6%;
  left: 50%;
  width: max-content;
  transform-origin: bottom center;
}
</style>
