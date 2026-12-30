<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageLayers, StagePictureMessage, TeamColors } from '~/lib/stage/stageLink'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'
import type { StageBall } from '~/utils/stage/stageBalls'

/**
 * One ball after the other in the same window, each from the serve to the attack. The one before
 * stays until the next can play, so there is always a picture.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  layers: StageLayers
  colors: TeamColors
  level: number
  src: string | null
  ball: StageBall
  still?: boolean
  mirror?: boolean
  picture?: StagePictureMessage | null
}>()
interface Film {
  key: string
  src: string
  ball: StageBall
  ready: boolean
}
const films = shallowRef<Film[]>([])
watch(
  () => [props.src, props.ball.rallyId, props.ball.from] as const,
  ([src]) => {
    if (!src) return void (films.value = [])
    const key = `${src}:${props.ball.from}`
    const before = films.value.filter(film => film.ready && film.key !== key).slice(-1)
    films.value = [...before, { key, src, ball: props.ball, ready: false }]
  },
  { immediate: true },
)
function onState(film: Film, state: string) {
  if (state === 'loading' || film.ready || !films.value.includes(film)) return
  films.value = [{ ...film, ready: true }]
}
// It has a place of its own; nothing on it makes room for the board around it.
provideStageLayout()
/** The way of the ball and who plays it; everything else would be too small here. */
const own = computed(() => ({ ...props.layers, boxes: false, court: false, speed: false }))
const copied = computed(() => props.mirror && props.picture)
</script>

<template>
  <div class="film">
    <div class="film__stage" :style="{ width: `${STAGE_WIDTH}px`, height: `${STAGE_HEIGHT}px` }">
      <StagePicture v-if="copied" :picture="picture!" />
      <template v-else>
        <StageClip
          v-for="film in films"
          :key="film.key"
          class="film__clip"
          :class="{ ready: film.ready }"
          :src="film.src"
          :from="film.ball.from"
          :to="film.ball.to"
          :active="!still"
          loop
          stored
          :overlay="{
            rallyId: film.ball.rallyId,
            match,
            analytics,
            layers: own,
            colors,
            level,
            quiet: true,
          }"
          @state="onState(film, $event)"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
.film {
  position: absolute;
  overflow: hidden;
  background: #0b0d10;
}
.film__stage {
  position: absolute;
  top: 0;
  left: 0;
  transform: scale(0.5);
  transform-origin: 0 0;
}
.film__clip {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 0.2s;
}
.film__clip.ready {
  opacity: 1;
}
/* Figures of the film; at half the size nobody reads them. */
.film :deep(.hud) {
  display: none;
}
</style>
