<script setup lang="ts">
import { fitDistance, orbitCamera, turnOrbit, zoomOrbit, type Orbit } from '~/lib/court/ballCamera'
import { drawCourt, OPEN_S, openCourt } from '~/utils/court/ballCourtDrawing'
import { flownAt, showSeconds, type Flight } from '~/utils/court/flights'

/**
 * Every ball of a match on one court, in three dimensions. They fly one after another, then stay as
 * a cloud of lines while the camera goes round. By hand it can be turned at any time.
 */
const props = withDefaults(
  defineProps<{
    flights: readonly Flight[]
    /** The colour of a flight; `null` for the others keeps them grey. */
    colorOf: (flight: Flight) => string
    colors: { home: string; away: string }
    names: { left: string; right: string }
    interactive?: boolean
    still?: boolean
    active?: string | null
    /** Pixels per CSS pixel at most. */
    sharp?: number
  }>(),
  { interactive: false, still: false, active: null, sharp: 2 },
)
const emit = defineEmits<{ pick: [id: string] }>()
const START: Orbit = { turn: -52, height: 24, zoom: 1.04 }
/** Turned by hand or by itself, the whole court stays in the picture, with the names beside it. */
const TURNS = [-90, -60, -30, 0]
const NAME_PX = 56
const SPIN_DEGREES_S = 7
const TAIL_S = 0.32
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
let orbit = { ...START }
let held = false
let clock = 0
let last = 0
let frame = 0
let size = { width: 0, height: 0 }
let fitted = 40
let places: { id: string; spots: { x: number; y: number }[] }[] = []

function draw() {
  const context = canvas.value?.getContext('2d')
  if (!context || !size.width) return
  const ratio = context.canvas.width / size.width
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, size.width, size.height)
  const camera = orbitCamera(orbit, size.width, size.height, fitted)
  const { project, open } = openCourt(camera, props.still ? OPEN_S : clock)
  context.globalAlpha = Math.min(1, open * 2)
  const unit = Math.min(2.4, Math.max(0.8, size.height / 520))
  drawCourt(context, project, {
    left: props.colors.home,
    right: props.colors.away,
    size: unit,
    names: props.names,
  })
  places = []
  const count = props.flights.length
  const crowd = Math.min(1, 46 / Math.max(1, count))
  context.lineCap = context.lineJoin = 'round'
  props.flights.forEach((flight, index) => {
    const until = props.still ? 99 : flownAt(index, count, clock - OPEN_S)
    if (until <= 0) return
    const chosen = props.active === flight.id
    const spots: { x: number; y: number; at: number }[] = []
    let before = flight.points[0]!
    for (const point of flight.points) {
      const over = point.at > until
      const share = over ? (until - before.at) / Math.max(0.001, point.at - before.at) : 1
      const spot = project({
        x: before.x + (point.x - before.x) * share,
        y: before.y + (point.y - before.y) * share,
        z: before.z + (point.z - before.z) * share,
      })
      if (spot) spots.push({ ...spot, at: over ? until : point.at })
      if (over) break
      before = point
    }
    if (spots.length < 2) return
    places.push({ id: flight.id, spots })
    const flying = !props.active && until < flight.points.at(-1)!.at + 0.05
    const color = props.colorOf(flight)
    context.strokeStyle = color
    context.globalAlpha = props.active
      ? chosen
        ? 1
        : 0.08
      : (flight.won ? 0.9 : 0.42) * (0.35 + 0.65 * crowd)
    context.lineWidth = unit * (chosen ? 4 : flight.won ? 2.2 : 1.3)
    context.beginPath()
    for (const spot of spots) context.lineTo(spot.x, spot.y)
    context.stroke()
    const end = spots.at(-1)!
    if (flying) {
      // The one that is in the air now is bright, with a short tail.
      context.globalAlpha = 1
      context.lineWidth = unit * 4
      context.beginPath()
      for (const spot of spots) if (spot.at >= until - TAIL_S) context.lineTo(spot.x, spot.y)
      context.stroke()
      context.fillStyle = '#ffffff'
      context.beginPath()
      context.arc(end.x, end.y, unit * 4.5, 0, 7)
      context.fill()
    } else if (flight.won || chosen) {
      context.fillStyle = color
      context.beginPath()
      context.arc(end.x, end.y, unit * (chosen ? 6 : 3), 0, 7)
      context.fill()
    }
  })
  context.globalAlpha = 1
}
function tick(now: number) {
  frame = 0
  const passed = Math.min(0.1, (now - last) / 1_000)
  last = now
  clock += passed
  if (!held) orbit = { ...orbit, turn: ((orbit.turn + SPIN_DEGREES_S * passed + 540) % 360) - 180 }
  draw()
  // By hand it stands still, so nothing has to be drawn until something changes.
  if (!held || clock < OPEN_S + showSeconds(props.flights)) wake()
}
function wake() {
  if (!frame && !props.still) frame = requestAnimationFrame(tick)
}
function replay() {
  clock = 0
  held = false
  last = performance.now()
  wake()
}
defineExpose({ replay })

let moved = 0
const fingers = new Map<number, { x: number; y: number }>()
const spread = () => {
  const [one, two] = [...fingers.values()]
  return one && two ? Math.hypot(one.x - two.x, one.y - two.y) : 0
}
function grab(event: PointerEvent) {
  if (!props.interactive) return
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  moved = 0
}
function drag(event: PointerEvent) {
  const before = fingers.get(event.pointerId)
  if (!before) return
  const wide = spread()
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  moved += Math.abs(event.clientX - before.x) + Math.abs(event.clientY - before.y)
  held = true
  orbit = wide
    ? zoomOrbit(orbit, spread() / wide)
    : turnOrbit(orbit, event.clientX - before.x, event.clientY - before.y)
  draw()
}
const NEAR_PX = 12
function release(event: PointerEvent) {
  if (!fingers.delete(event.pointerId) || moved > 4) return
  // A press without a move means the ball under it.
  const box = canvas.value!.getBoundingClientRect()
  const [x, y] = [event.clientX - box.left, event.clientY - box.top]
  let best: { id: string; far: number } | null = null
  for (const place of places)
    for (const spot of place.spots) {
      const far = Math.hypot(spot.x - x, spot.y - y)
      if (far < (best?.far ?? NEAR_PX)) best = { id: place.id, far }
    }
  if (best) emit('pick', best.id)
}
function wheel(event: WheelEvent) {
  if (!props.interactive) return
  event.preventDefault()
  held = true
  orbit = zoomOrbit(orbit, Math.exp(-event.deltaY * 0.0025))
  draw()
}

function measure() {
  const element = canvas.value
  if (!element?.clientWidth) return
  const ratio = Math.min(props.sharp, window.devicePixelRatio || 1)
  size = { width: element.clientWidth, height: element.clientHeight }
  element.width = Math.round(size.width * ratio)
  element.height = Math.round(size.height * ratio)
  const room = props.interactive ? Math.max(200, size.width - NAME_PX * 2) : size.width
  fitted = Math.max(
    ...(props.interactive ? TURNS : [START.turn]).map(turn =>
      fitDistance({ ...START, turn, zoom: 1 }, room, size.height),
    ),
  )
  draw()
}
let observer: ResizeObserver | null = null
watch(() => props.flights.map(flight => flight.id).join(), replay)
watch(() => [props.active, props.colors, props.colorOf], draw)
onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  if (canvas.value) observer.observe(canvas.value)
  last = performance.now()
  wake()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
})
</script>

<template>
  <canvas
    ref="canvas"
    class="flights"
    :class="{ interactive }"
    role="img"
    :aria-label="`${flights.length} 條球路的立體圖`"
    @pointerdown="grab"
    @pointermove="drag"
    @pointerup="release"
    @pointercancel="fingers.delete($event.pointerId)"
    @wheel="wheel"
    @dblclick="interactive && replay()"
  />
</template>

<style scoped>
.flights {
  width: 100%;
  height: 100%;
  display: block;
}
.flights.interactive {
  cursor: grab;
  touch-action: none;
}
.flights.interactive:active {
  cursor: grabbing;
}
</style>
