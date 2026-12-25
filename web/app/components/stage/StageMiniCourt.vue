<script setup lang="ts">
import type { CoachRallyReplay } from '~/lib/coachDomain'
import {
  HALF_LENGTH,
  HALF_WIDTH,
  NET_BOTTOM,
  NET_TOP,
  projector,
  type CourtCamera,
  type Spot,
} from '~/lib/courtCamera'
import type { TeamColors } from '~/lib/stageLink'
import { ballRoute, ballSpot } from '~/utils/stageBallRoute'

/**
 * A small model of the court in the corner of a replay. With a ball measured in 3D it is seen from
 * the side and the ball flies; otherwise it is a map from above with the way between the hitters.
 */
const props = defineProps<{
  replay: CoachRallyReplay | null
  video: HTMLVideoElement | null
  colors: TeamColors
  /** The home team is on the right side in this rally. */
  turned: boolean
  names: { left: string; right: string }
}>()

const WIDTH = 560
const HEIGHT = 330
const SPACE: CourtCamera = {
  turn: -16,
  height: 24,
  distance: 70,
  screenX: WIDTH / 2,
  screenY: 205,
  light: 1,
}
const FLOOR: CourtCamera = { ...SPACE, turn: 0, height: 89.9, distance: 74, screenY: 165 }
const TRAIL_S = 0.5
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const route = computed(() => ballRoute(props.replay))
let frame = 0
let drawnAt = -1

function draw() {
  const context = canvas.value?.getContext('2d')
  const path = route.value
  if (!context || !path) return
  const at = props.video?.currentTime ?? 0
  drawnAt = at
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, WIDTH, HEIGHT)
  const space = path.kind === 'space'
  const project = projector(space ? SPACE : FLOOR)
  const line = (spots: Spot[], close = false) => {
    context.beginPath()
    for (const spot of spots) {
      const point = project(spot)
      if (point) context.lineTo(point.x, point.y)
    }
    if (close) context.closePath()
  }
  const half = (from: number, to: number, color: string) => {
    line(
      [
        { x: from, y: -HALF_WIDTH },
        { x: to, y: -HALF_WIDTH },
        { x: to, y: HALF_WIDTH },
        { x: from, y: HALF_WIDTH },
      ],
      true,
    )
    context.fillStyle = `${color}38`
    context.fill()
    context.strokeStyle = '#ffffffd0'
    context.lineWidth = 2.5
    context.stroke()
  }
  const [left, right] = props.turned
    ? [props.colors.away, props.colors.home]
    : [props.colors.home, props.colors.away]
  half(-HALF_LENGTH, 0, left)
  half(0, HALF_LENGTH, right)
  context.strokeStyle = '#ffffff70'
  context.lineWidth = 1.5
  for (const x of [-3, 3]) {
    line([
      { x, y: -HALF_WIDTH },
      { x, y: HALF_WIDTH },
    ])
    context.stroke()
  }
  if (space) {
    line(
      [
        { x: 0, y: -HALF_WIDTH, z: NET_BOTTOM },
        { x: 0, y: HALF_WIDTH, z: NET_BOTTOM },
        { x: 0, y: HALF_WIDTH, z: NET_TOP },
        { x: 0, y: -HALF_WIDTH, z: NET_TOP },
      ],
      true,
    )
    context.fillStyle = '#ffffff30'
    context.fill()
    context.strokeStyle = '#ffffff'
    context.stroke()
  }
  const lift = (spot: Required<Spot>) => (space ? spot : { ...spot, z: 0 })
  // Every flight up to now, the newest the brightest.
  const now = path.stops.findLastIndex(stop => stop.at <= at)
  for (let index = 0; index <= now; index += 1) {
    const from = path.stops[index]!
    const to = path.stops[index + 1]
    const age = now - index
    if (to) {
      const spots: Spot[] = []
      for (let step = 0; step <= 20; step += 1) {
        const time = from.at + ((to.at - from.at) * step) / 20
        if (time > at) break
        const spot = ballSpot(path, Math.min(time, to.at - 0.0001))
        if (spot) spots.push(lift(spot))
      }
      line(spots)
      context.strokeStyle = '#f7cf47'
      context.globalAlpha = Math.max(0.18, 0.9 - age * 0.28)
      context.lineWidth = age ? 2.5 : 4
      context.stroke()
      context.globalAlpha = 1
    }
    const place = project(lift(from))
    if (!place) continue
    context.beginPath()
    context.arc(place.x, place.y, age ? 4 : 6, 0, 7)
    context.fillStyle = '#ffffff'
    context.globalAlpha = Math.max(0.3, 1 - age * 0.2)
    context.fill()
    context.globalAlpha = 1
  }
  const ball = ballSpot(path, at)
  if (!ball) return
  const ground = project({ ...ball, z: 0 })
  const place = project(lift(ball))
  if (!ground || !place) return
  if (space) {
    context.beginPath()
    context.ellipse(ground.x, ground.y, 8, 3.5, 0, 0, 7)
    context.fillStyle = '#00000090'
    context.fill()
    context.beginPath()
    context.moveTo(ground.x, ground.y)
    context.lineTo(place.x, place.y)
    context.strokeStyle = '#ffffff45'
    context.lineWidth = 1.5
    context.stroke()
  }
  const old = ballSpot(path, at - TRAIL_S / 10)
  const tail = old && project(lift(old))
  if (tail) {
    context.beginPath()
    context.moveTo(tail.x, tail.y)
    context.lineTo(place.x, place.y)
    context.strokeStyle = '#ffe58a'
    context.lineWidth = 9
    context.lineCap = 'round'
    context.stroke()
    context.lineCap = 'butt'
  }
  context.beginPath()
  context.arc(place.x, place.y, 9, 0, 7)
  context.fillStyle = '#f7cf47'
  context.fill()
  context.strokeStyle = '#14171c'
  context.lineWidth = 2
  context.stroke()
}
function tick() {
  if (props.video && props.video.currentTime !== drawnAt) draw()
  frame = requestAnimationFrame(tick)
}
watch([route, () => props.colors, () => props.turned, canvas], draw, { flush: 'post' })
onMounted(tick)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <figure v-if="route" class="mini">
    <figcaption>
      <strong>{{ route.kind === 'space' ? '3D 球路' : '俯視球路' }}</strong
      ><span>{{ route.kind === 'space' ? 'AI 估算' : '依擊球者位置' }}</span>
    </figcaption>
    <canvas ref="canvas" :width="WIDTH" :height="HEIGHT" aria-hidden="true" />
    <p>
      <span>{{ names.left }}</span
      ><span>{{ names.right }}</span>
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
  border-radius: 6px;
  background: #0f1217d9;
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
.mini figcaption {
  display: flex;
  align-items: baseline;
  gap: 2.5cqw;
  padding: 2.5cqw 3.6cqw 0;
  font-size: 4.8cqw;
}
.mini figcaption span,
.mini p {
  color: #c3cad3;
  font-size: 4cqw;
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
