<script setup lang="ts">
import { animate } from 'motion-v'
import {
  COURT_CAMERAS,
  courtSpot,
  HALF_LENGTH,
  HALF_WIDTH,
  mixCameras,
  NET_BOTTOM,
  NET_TOP,
  projector,
  type CourtViewName,
  type Spot,
} from '~/lib/courtCamera'
import { curve, FOCUS, prefersStill, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import type { StageRoute } from '~/utils/stagePresentation'

/** The one court of the big screen, in three dimensions. Scenes only move the camera. */
const props = defineProps<{
  view: CourtViewName
  color: string
  routes: StageRoute[]
  /** The contacts of a real rally, played as a flying ball. */
  flight: { x: number; y: number; at: number }[]
  /** Nothing is drawn while a picture covers it. */
  covered?: boolean
  still?: boolean
  /** The camera stands still between two scenes, on a busy computer. */
  calm?: boolean
  /** Screen pixels per stage pixel; a small monitor needs no full-size drawing. */
  scale?: number
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const BALL = '#f7cf47'
const DRIFT_DEGREES = 2.4
const DRIFT_S = 14
const ROUTE_S = 0.75
const ROUTES_SPREAD_S = 1.8
const PAUSE_S = 1.4
const GRAVITY = 9.8
const TOUCH_HEIGHT = 1.9
const SPIKE_HEIGHT = 2.9

/** A slow camera looks the same at half the rate. */
const DRIFT_FRAME_MS = 32
const FADE_OUT_MS = 500

let camera = COURT_CAMERAS[props.view]
let running: ReturnType<typeof animate> | null = null
let frame = 0
let routesSince = 0
let flightSince = 0
let driftedS = 0
let lastFrame = 0
let lastDrawn = 0
let coveredSince = 0

/** At a tenth of the light nobody sees the camera drift, so a board stands still. */
const drifts = () => !props.still && !props.calm && props.view !== 'board' && !prefersStill()
const routesMove = (now: number) =>
  !props.still &&
  props.routes.length > 0 &&
  now - routesSince < (0.25 + ROUTES_SPREAD_S + ROUTE_S) * 1_000 + 100

/** Draws one picture, and more only as long as something moves in it. */
function wake() {
  if (!frame) frame = requestAnimationFrame(tick)
}
function tick(now: number) {
  frame = 0
  // It is still seen for a moment while the picture above it comes up.
  if (props.covered && now - coveredSince > FADE_OUT_MS) return
  const passed = Math.min(100, now - lastFrame)
  lastFrame = now
  const moves = running !== null || routesMove(now) || (props.flight.length > 1 && !props.still)
  if (drifts()) driftedS += passed / 1_000
  if (moves || now - lastDrawn >= DRIFT_FRAME_MS || !drifts()) {
    lastDrawn = now
    draw(now)
  }
  if (moves || drifts()) wake()
}

watch(
  () => props.view,
  view => {
    running?.stop()
    running = null
    const from = camera
    const to = COURT_CAMERAS[view]
    if (props.still || props.covered || prefersStill()) {
      camera = to
      wake()
      return
    }
    running = animate(0, 1, {
      duration: FOCUS.s * 1.5,
      ease: curve(FOCUS.ease),
      onUpdate: at => (camera = mixCameras(from, to, at)),
      onComplete: () => {
        camera = to
        running = null
      },
    })
    wake()
  },
)
watch(
  () => props.covered,
  covered => {
    if (covered) coveredSince = performance.now()
    wake()
  },
)
watch([() => props.color, () => props.still, () => props.calm, () => props.scale], wake, {
  flush: 'post',
})
// The figures are fetched again every few seconds; only new ones may start the drawing over.
watch(
  () => JSON.stringify(props.routes),
  () => {
    routesSince = performance.now()
    wake()
  },
)
watch(
  () => JSON.stringify(props.flight),
  () => {
    flightSince = performance.now()
    wake()
  },
)
const pixels = computed(() => {
  const ratio = import.meta.client ? window.devicePixelRatio || 1 : 1
  const share = Math.min(1, Math.max(0.2, (props.scale ?? 1) * ratio))
  return { width: Math.round(STAGE_WIDTH * share), height: Math.round(STAGE_HEIGHT * share) }
})

function draw(now: number) {
  const context = canvas.value?.getContext('2d')
  if (!context) return
  const { width, height } = pixels.value
  context.setTransform(width / STAGE_WIDTH, 0, 0, height / STAGE_HEIGHT, 0, 0)
  context.clearRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT)
  const drift = Math.sin((driftedS / DRIFT_S) * Math.PI * 2) * DRIFT_DEGREES
  const project = projector({ ...camera, turn: camera.turn + drift })
  const light = camera.light

  const shape = (spots: Spot[], close = true) => {
    context.beginPath()
    let started = false
    for (const spot of spots) {
      const point = project(spot)
      if (!point) continue
      if (started) context.lineTo(point.x, point.y)
      else context.moveTo(point.x, point.y)
      started = true
    }
    if (close) context.closePath()
  }
  const slab = (x1: number, y1: number, x2: number, y2: number) =>
    shape([
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ])

  // Floor: polished, brightest under the net.
  const middle = project({ x: 0, y: 0 })
  if (middle) {
    const glow = context.createRadialGradient(middle.x, middle.y, 0, middle.x, middle.y, 1_050)
    glow.addColorStop(0, `rgba(214,226,240,${0.26 * light})`)
    glow.addColorStop(1, `rgba(120,134,150,${0.05 * light})`)
    context.fillStyle = glow
    slab(-HALF_LENGTH, -HALF_WIDTH, HALF_LENGTH, HALF_WIDTH)
    context.fill()
  }
  const LINE = 0.045
  context.fillStyle = `rgba(255,255,255,${0.82 * light})`
  for (const x of [-HALF_LENGTH, -3, 3, HALF_LENGTH]) {
    slab(x - LINE, -HALF_WIDTH, x + LINE, HALF_WIDTH)
    context.fill()
  }
  for (const y of [-HALF_WIDTH, HALF_WIDTH]) {
    slab(-HALF_LENGTH, y - LINE, HALF_LENGTH, y + LINE)
    context.fill()
  }

  // Net: posts, mesh and the white tape.
  const post = HALF_WIDTH + 0.7
  context.strokeStyle = `rgba(255,255,255,${0.16 * light})`
  context.lineWidth = 1.2
  for (let y = -HALF_WIDTH; y <= HALF_WIDTH + 0.01; y += 0.3) {
    shape(
      [
        { x: 0, y, z: NET_BOTTOM },
        { x: 0, y, z: NET_TOP },
      ],
      false,
    )
    context.stroke()
  }
  for (let z = NET_BOTTOM; z <= NET_TOP; z += 0.2) {
    shape(
      [
        { x: 0, y: -HALF_WIDTH, z },
        { x: 0, y: HALF_WIDTH, z },
      ],
      false,
    )
    context.stroke()
  }
  context.strokeStyle = `rgba(255,255,255,${0.95 * light})`
  context.lineWidth = 6
  shape(
    [
      { x: 0, y: -post, z: NET_TOP },
      { x: 0, y: post, z: NET_TOP },
    ],
    false,
  )
  context.stroke()
  context.strokeStyle = `rgba(190,200,212,${0.7 * light})`
  context.lineWidth = 7
  for (const y of [-post, post]) {
    shape(
      [
        { x: 0, y },
        { x: 0, y, z: NET_TOP + 0.1 },
      ],
      false,
    )
    context.stroke()
  }

  drawRoutes(context, project, now)
  drawBall(context, project, now)
}

type Project = ReturnType<typeof projector>
function drawRoutes(context: CanvasRenderingContext2D, project: Project, now: number) {
  const { routes } = props
  const gap = Math.min(0.13, ROUTES_SPREAD_S / Math.max(1, routes.length))
  const since = props.still ? 60 : (now - routesSince) / 1_000 - 0.25
  context.lineCap = 'round'
  routes
    .toSorted((left, right) => Number(left.won) - Number(right.won))
    .forEach((route, index) => {
      const drawn = Math.min(1, Math.max(0, (since - index * gap) / ROUTE_S))
      if (!drawn) return
      // Teams change ends, so every ball is shown flying from left to right.
      const turn = route.end.x < route.start.x
      const place = (point: { x: number; y: number }) =>
        courtSpot(turn ? { x: 1 - point.x, y: 1 - point.y } : point)
      const start = place(route.start)
      const end = place(route.end)
      const at = (share: number): Spot => ({
        x: start.x + (end.x - start.x) * share,
        y: start.y + (end.y - start.y) * share,
        z: SPIKE_HEIGHT * (1 - share) + 2.2 * share * (1 - share),
      })
      const trace = (flat: boolean) => {
        context.beginPath()
        for (let step = 0; step <= 24; step += 1) {
          const spot = at((step / 24) * drawn)
          const point = project(flat ? { ...spot, z: 0 } : spot)
          if (point) context.lineTo(point.x, point.y)
        }
        context.stroke()
      }
      context.strokeStyle = 'rgba(0,0,0,0.35)'
      context.lineWidth = route.won ? 7 : 4
      trace(true)
      const from = project(at(0))
      const to = project(at(1))
      if (!from || !to) return
      const fade = context.createLinearGradient(from.x, from.y, to.x, to.y)
      if (route.won) {
        fade.addColorStop(0, `${props.color}40`)
        fade.addColorStop(1, props.color)
      } else {
        fade.addColorStop(0, 'rgba(255,255,255,0.08)')
        fade.addColorStop(1, 'rgba(255,255,255,0.42)')
      }
      context.strokeStyle = fade
      context.lineWidth = route.won ? 7 : 3
      trace(false)
      if (drawn < 1) return
      context.beginPath()
      const reach = 0.2 * to.scale
      context.ellipse(to.x, to.y, reach, reach * Math.sin((camera.height * Math.PI) / 180), 0, 0, 7)
      if (route.won) {
        context.fillStyle = '#fff'
        context.fill()
      } else {
        context.lineWidth = 3
        context.strokeStyle = 'rgba(255,255,255,0.5)'
        context.stroke()
      }
    })
}

function drawBall(context: CanvasRenderingContext2D, project: Project, now: number) {
  const hits = props.flight
  const first = hits[0]
  const last = hits.at(-1)
  if (!first || !last || last.at <= first.at) return
  const at = first.at + (((now - flightSince) / 1_000) % (last.at - first.at + PAUSE_S))
  const index = Math.max(
    0,
    hits.findLastIndex(hit => hit.at <= at),
  )
  const spotAt = (time: number): Spot => {
    const from = hits[index]!
    const to = hits[index + 1] ?? from
    const share =
      to.at > from.at ? Math.min(1, Math.max(0, (time - from.at) / (to.at - from.at))) : 1
    const [start, end] = [courtSpot(from), courtSpot(to)]
    return {
      x: start.x + (end.x - start.x) * share,
      y: start.y + (end.y - start.y) * share,
      // A ball in the air falls freely, so the time between two touches gives its height.
      z: TOUCH_HEIGHT + (GRAVITY * (to.at - from.at) ** 2 * share * (1 - share)) / 2,
    }
  }
  const spot = spotAt(at)
  const ground = project({ ...spot, z: 0 })
  const ball = project(spot)
  if (!ground || !ball) return
  context.fillStyle = 'rgba(0,0,0,0.45)'
  context.beginPath()
  context.ellipse(ground.x, ground.y, 0.2 * ground.scale, 0.06 * ground.scale, 0, 0, 7)
  context.fill()
  context.lineCap = 'round'
  for (let step = 10; step > 0; step -= 1) {
    const older = project(spotAt(at - step * 0.018))
    const newer = project(spotAt(at - (step - 1) * 0.018))
    if (!older || !newer) continue
    context.strokeStyle = `rgba(247,207,71,${0.3 * (1 - step / 11)})`
    context.lineWidth = 0.2 * ball.scale * (1 - step / 14)
    context.beginPath()
    context.moveTo(older.x, older.y)
    context.lineTo(newer.x, newer.y)
    context.stroke()
  }
  const radius = 0.15 * ball.scale
  const shine = context.createRadialGradient(
    ball.x - radius * 0.35,
    ball.y - radius * 0.45,
    radius * 0.1,
    ball.x,
    ball.y,
    radius,
  )
  shine.addColorStop(0, '#fff6d2')
  shine.addColorStop(0.45, BALL)
  shine.addColorStop(1, '#a87d13')
  context.fillStyle = shine
  context.beginPath()
  context.arc(ball.x, ball.y, radius, 0, 7)
  context.fill()
}

onMounted(() => {
  routesSince = flightSince = performance.now()
  wake()
})
onBeforeUnmount(() => {
  running?.stop()
  cancelAnimationFrame(frame)
})
</script>

<template>
  <canvas
    ref="canvas"
    class="court"
    :class="{ covered }"
    :width="pixels.width"
    :height="pixels.height"
    aria-hidden="true"
  />
</template>

<style scoped>
.court {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transition: opacity 0.2s linear;
}
/* It goes only when the picture in front of it can be seen, so the screen is never empty. */
.court.covered {
  opacity: 0;
  transition-delay: 0.25s;
}
</style>
