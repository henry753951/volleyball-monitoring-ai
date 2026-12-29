<script setup lang="ts">
import { fitDistance } from '~/lib/court/ballCamera'
import type { Spot } from '~/lib/court/courtCamera'
import { inkOn } from '~/lib/match/shirtColors'
import { prefersStill } from '~/lib/stage/stageMotion'
import { drawCourt, OPEN_S, openCourt } from '~/utils/court/ballCourtDrawing'
import { isIn, zoneCells, type ZoneSpot } from '~/utils/court/courtZones'

/**
 * Tells without a word whose balls these are and where they come down: both teams stand on their
 * own half, the balls fly over the net one after another, and the zone they hit lights up and
 * counts. In the end the camera stands behind the team that this is about.
 */
export interface ZoneBall extends ZoneSpot {
  /** Where it was hit, in court metres, by a team that plays from the left. */
  from: { x: number; y: number }
  serve: boolean
}
const props = defineProps<{
  balls: readonly ZoneBall[]
  /** The side of the team that hits; the balls come down on the other one. */
  hitter: 'home' | 'away'
  /** Whose view it is: of the attack, or of the team that loses the points. */
  about: 'home' | 'away'
  colors: { home: string; away: string }
  names: { left: string; right: string }
  marked: { row: number; column: number } | null
  /** Parts along each side of the half. */
  cut: 3 | 6
  still?: boolean
}>()
const emit = defineEmits<{ settled: [] }>()

const WIDTH = 1920
const HEIGHT = 1080
const FIRST_S = OPEN_S
const SHOWN_S = 4.2
const LONGEST_GAP_S = 0.22
const FLIGHT_S = 0.6
const CAMERA_S = { from: 1.6, to: 4.4 }
const MARK_S = 0.5
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
let frame = 0
let clock = 0
let last = 0
let done = false

const direction = computed(() => (props.hitter === 'home' ? 1 : -1))
const inside = computed(() => props.balls.filter(isIn))
const cells = computed(() => zoneCells(props.balls, props.cut))
const gap = computed(() => Math.min(LONGEST_GAP_S, SHOWN_S / Math.max(1, props.balls.length)))
const lasts = computed(() =>
  Math.max(CAMERA_S.to, FIRST_S + gap.value * props.balls.length + FLIGHT_S),
)
/** On the floor of the other half. A team on the right sees everything turned round. */
const floor = (depth: number, across: number): Spot => ({
  x: direction.value * depth * 9,
  y: direction.value * (4.5 - across * 9),
})
const smooth = (share: number) => {
  const at = Math.min(1, Math.max(0, share))
  return at * at * (3 - 2 * at)
}
function camera() {
  const near = smooth((clock - CAMERA_S.from) / (CAMERA_S.to - CAMERA_S.from))
  // Behind the team that this is about; before that from the side, where both can be seen.
  const behind = props.about === 'home' ? -83 : 97
  const side = props.about === 'home' ? -26 : 26 + 14
  const turn = side + (behind - side) * near
  const target = direction.value * 4.5
  const wide = fitDistance({ turn: side, height: 30, zoom: 1 }, 1_250, 900)
  return {
    turn: turn + Math.sin(clock * 0.35) * 1.6,
    height: 26 + near * 48,
    distance: wide * (1 - near * 0.3),
    screenX: 960 + 330 * (0.75 + near * 0.25),
    screenY: 610,
    light: 1,
    look: { x: target * near * 0.72, y: 0 },
  }
}

function draw() {
  const context = canvas.value?.getContext('2d')
  if (!context) return
  const share = context.canvas.width / WIDTH
  context.setTransform(share, 0, 0, share, 0, 0)
  context.clearRect(0, 0, WIDTH, HEIGHT)
  const { project, open } = openCourt(camera(), clock)
  context.globalAlpha = Math.min(1, open * 2)
  const color = props.colors[props.hitter]
  const landed = (index: number) => clock >= FIRST_S + index * gap.value + FLIGHT_S
  const down = props.balls.filter((_, index) => landed(index))
  const counts = zoneCells(down, props.cut)
  const most = Math.max(1, ...cells.value.map(cell => cell.count))
  const spots: { x: number; y: number; size: number; count: number; strong: boolean }[] = []
  drawCourt(context, project, {
    left: props.colors.home,
    right: props.colors.away,
    size: 1.7,
    strong: true,
    names: props.names,
    // On the floor, under the net and the lines.
    onFloor: () => {
      for (const cell of counts) {
        const corners = [
          floor(cell.row / props.cut, cell.column / props.cut),
          floor(cell.row / props.cut, (cell.column + 1) / props.cut),
          floor((cell.row + 1) / props.cut, (cell.column + 1) / props.cut),
          floor((cell.row + 1) / props.cut, cell.column / props.cut),
        ].map(project)
        const middle = project(floor((cell.row + 0.5) / props.cut, (cell.column + 0.5) / props.cut))
        if (corners.includes(null) || !middle) continue
        context.beginPath()
        for (const corner of corners) context.lineTo(corner!.x, corner!.y)
        context.closePath()
        context.fillStyle = '#12161b'
        context.fill()
        if (cell.count) {
          context.globalAlpha = 0.16 + (0.8 * cell.count) / most
          context.fillStyle = color
          context.fill()
          context.globalAlpha = 1
        }
        context.strokeStyle = '#ffffff40'
        context.lineWidth = 2
        context.stroke()
        const mark =
          clock >= lasts.value &&
          props.marked?.row === cell.row &&
          props.marked.column === cell.column
        if (mark) {
          context.strokeStyle = '#f7cf47'
          context.lineWidth = 9 * smooth((clock - lasts.value) / MARK_S)
          context.stroke()
        }
        if (cell.count)
          spots.push({
            x: middle.x,
            y: middle.y,
            size: (middle.scale * 4.65) / props.cut,
            count: cell.count,
            strong: cell.count / most > 0.55,
          })
      }
    },
  })
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const spot of spots) {
    context.font = `780 ${spot.size}px 'Archivo Variable', sans-serif`
    context.fillStyle = spot.strong ? inkOn(color) : '#ffffff'
    context.fillText(String(spot.count), spot.x, spot.y)
  }
  context.textBaseline = 'alphabetic'
  context.lineCap = 'round'
  props.balls.forEach((ball, index) => {
    const since = clock - FIRST_S - index * gap.value
    if (since < 0 || since > FLIGHT_S + 0.35) return
    const end = floor(ball.depth, ball.across)
    const start = { x: direction.value * ball.from.x, y: direction.value * ball.from.y }
    // Start and end are measured; the bow between them only has to clear the net.
    const at = (part: number): Spot => ({
      x: start.x + (end.x - start.x) * part,
      y: start.y + (end.y - start.y) * part,
      z: 2.8 * (1 - part) + (ball.serve ? 7 : 2.6) * part * (1 - part),
    })
    const part = Math.min(1, since / FLIGHT_S)
    const fade = since > FLIGHT_S ? 1 - (since - FLIGHT_S) / 0.35 : 1
    context.strokeStyle = color
    context.lineWidth = 7
    context.globalAlpha = 0.85 * fade
    context.beginPath()
    for (let step = 0; step <= 14; step += 1) {
      const point = project(at(Math.max(0, part - 0.45) + (step / 14) * Math.min(part, 0.45)))
      if (point) context.lineTo(point.x, point.y)
    }
    context.stroke()
    const ballAt = project(at(part))
    if (ballAt && part < 1) {
      context.globalAlpha = 1
      context.fillStyle = '#f7cf47'
      context.beginPath()
      context.arc(ballAt.x, ballAt.y, Math.max(9, ballAt.scale * 0.17), 0, 7)
      context.fill()
    } else if (ballAt) {
      const ring = (since - FLIGHT_S) / 0.35
      context.globalAlpha = 1 - ring
      context.strokeStyle = '#ffffff'
      context.lineWidth = 5
      context.beginPath()
      context.ellipse(ballAt.x, ballAt.y, 14 + ring * 46, 8 + ring * 24, 0, 0, 7)
      context.stroke()
    }
    context.globalAlpha = 1
  })
}
function tick(now: number) {
  frame = 0
  clock += Math.min(0.1, (now - last) / 1_000)
  last = now
  if (!done && clock >= lasts.value) {
    done = true
    emit('settled')
  }
  draw()
  frame = requestAnimationFrame(tick)
}
function begin() {
  done = false
  clock = 0
  last = performance.now()
  if (props.still || prefersStill()) {
    clock = lasts.value + 1
    emit('settled')
    draw()
  } else if (!frame) frame = requestAnimationFrame(tick)
}
watch(
  () => `${props.hitter}${props.about}${props.cut}${inside.value.map(ball => ball.id).join()}`,
  begin,
)
watch(() => props.colors, draw)
onMounted(begin)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <canvas ref="canvas" width="1920" height="1080" aria-hidden="true" />
</template>

<style scoped>
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
