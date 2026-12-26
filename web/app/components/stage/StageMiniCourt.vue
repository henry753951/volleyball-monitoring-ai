<script setup lang="ts">
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { followCamera } from '~/lib/ballCamera'
import type { CourtCamera } from '~/lib/courtCamera'
import type { TeamColors } from '~/lib/stageLink'
import { drawBallCourt } from '~/utils/ballCourtDrawing'
import { ballRoute } from '~/utils/stageBallRoute'

/**
 * A small model of the court in the corner of a replay: the ball flies as it was measured and the
 * camera goes with it. Without a measured ball there is nothing worth showing to an audience.
 */
const props = defineProps<{
  replay: CoachRallyReplay | null
  /** The time of the video frame on screen, the same that the boxes are drawn for. */
  clock: { at: number }
  colors: TeamColors
  /** The home team is on the right side in this rally. */
  turned: boolean
}>()

const WIDTH = 560
const HEIGHT = 330
const SIDE: CourtCamera = {
  turn: -14,
  height: 25,
  distance: 71,
  screenX: WIDTH / 2,
  screenY: 196,
  light: 1,
}
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const route = computed(() => {
  const path = ballRoute(props.replay, { estimate: true })
  return path?.kind === 'space' ? path : null
})
let frame = 0
let drawnAt = -1
/** The ball is still in the air. A court of a picture that nobody sees does not count. */
useStageGate().busy(() => {
  const end = route.value?.landing?.at ?? route.value?.track?.at(-1)?.at
  return (
    end !== undefined &&
    props.clock.at < end - 0.05 &&
    Boolean(canvas.value && !canvas.value.closest('.hidden, .waiting'))
  )
})

function draw() {
  const context = canvas.value?.getContext('2d')
  const path = route.value
  if (!context || !path) return
  const { at } = props.clock
  drawnAt = at
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, WIDTH, HEIGHT)
  const [left, right] = props.turned
    ? [props.colors.away, props.colors.home]
    : [props.colors.home, props.colors.away]
  drawBallCourt(context, {
    route: path,
    at,
    camera: followCamera(path, at, SIDE),
    glass: true,
    size: 1.25,
    left,
    right,
  })
}
function tick() {
  if (props.clock.at !== drawnAt) draw()
  frame = requestAnimationFrame(tick)
}
watch([route, () => props.colors, () => props.turned, canvas], draw, { flush: 'post' })
onMounted(tick)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <figure v-if="route" class="mini">
    <canvas ref="canvas" :width="WIDTH" :height="HEIGHT" aria-hidden="true" />
  </figure>
</template>

<style scoped>
.mini {
  width: 440px;
  margin: 0;
  /* Its lines have to stand out from a bright hall without a box behind them. */
  filter: drop-shadow(0 2px 5px #000a);
}
.mini.small {
  width: 330px;
}
.mini.large {
  width: 600px;
}
.mini canvas {
  width: 100%;
  display: block;
}
</style>
