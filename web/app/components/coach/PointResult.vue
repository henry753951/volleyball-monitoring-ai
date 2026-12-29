<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import { pointHero } from '~/utils/replay/pointPlay'
import { sidesOf, stageScore } from '~/utils/stage/stagePresentation'
/** Over a highlight whose it is, and after it who got the point. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  rally: CoachRally
  over: boolean
}>()
const root = useTemplateRef<HTMLElement>('root')
const { width } = useElementSize(root)
const sides = computed(() => sidesOf(props.match, props.rally))
const score = computed(() => stageScore(props.match, props.rally))
const hero = computed(() => pointHero(props.analytics, props.rally))
const winner = computed(() =>
  props.rally.scoring_team_id === score.value?.home.team.id
    ? 'home'
    : props.rally.scoring_team_id === score.value?.away.team.id
      ? 'away'
      : null,
)
const WIDEST = 1_100
const scale = computed(() => Math.min(0.7, (width.value * 0.93) / WIDEST))
</script>
<template>
  <div ref="root" class="result">
    <template v-if="winner && sides && score && width">
      <Transition name="plate" appear>
        <div
          v-if="!over && hero?.action"
          class="plate-place"
          :style="{ transform: `scale(${scale})` }"
        >
          <ReplayHighlightPlate :hero="hero" :side="winner" :team="score[winner].team.name" />
        </div>
      </Transition>
      <div v-if="over" class="bar" :style="{ transform: `translateX(-50%) scale(${scale})` }">
        <ReplayPointStrip :score="score" :winner="winner" :left="sides.left.side" :hero="hero" />
      </div>
    </template>
  </div>
</template>
<style scoped>
.result {
  position: absolute;
  pointer-events: none;
  overflow: hidden;
  z-index: 4;
}
.bar,
.plate-place {
  position: absolute;
  bottom: 6%;
  width: max-content;
}
.bar {
  left: 50%;
  transform-origin: bottom center;
}
.plate-place {
  left: 3%;
  transform-origin: bottom left;
}
.plate-enter-active,
.plate-leave-active {
  transition: opacity 180ms ease;
}
.plate-enter-from,
.plate-leave-to {
  opacity: 0;
}
</style>
