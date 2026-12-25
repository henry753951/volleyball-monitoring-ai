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
  names: { left: string; right: string }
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
  const path = ballRoute(props.replay)
  return path?.kind === 'space' ? path : null
})
let frame = 0
let drawnAt = -1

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
  <figure v-if="route" class="mini" data-copy="box">
    <canvas ref="canvas" :width="WIDTH" :height="HEIGHT" aria-hidden="true" />
    <p>
      <span data-copy>{{ names.left }}</span
      ><span data-copy>{{ names.right }}</span>
    </p>
  </figure>
</template>

<style scoped>
.mini {
  position: absolute;
  z-index: 2;
  top: 4.4%;
  right: 2.9%;
  width: 29.2%;
  margin: 0;
  overflow: hidden;
  container-type: inline-size;
  border-radius: 3px;
  background: #0f1217e6;
  color: var(--chalk);
}
.mini.below {
  top: 15%;
}
.mini.left {
  top: 4.4%;
  right: auto;
  left: 2.9%;
}
.mini p {
  color: #c3cad3;
  font-size: 4.4cqw;
}
.mini canvas {
  width: 100%;
  display: block;
}
.mini p {
  display: flex;
  justify-content: space-between;
  gap: 3.6cqw;
  margin: 0;
  padding: 0 3.6cqw 2.5cqw;
}
.mini p span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
