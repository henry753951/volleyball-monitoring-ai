<script setup lang="ts">
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import type { ReplayPath } from '~/lib/coach/coachDomain'
import type { ReplayClock } from '~/utils/replay/replayClock'
import { useLocalStorage } from '@vueuse/core'
import { animate } from 'motion-v'
import {
  fitDistance,
  orbitCamera,
  ORBITS,
  turnOrbit,
  zoomOrbit,
  type Orbit,
  type OrbitName,
} from '~/lib/court/ballCamera'
import { courtSpot, HALF_LENGTH, HALF_WIDTH } from '~/lib/court/courtCamera'
import { drawBallCourt, drawCourtFigure, stretches } from '~/utils/court/ballCourtDrawing'
import { courtFloorPoint, courtFloorViewBox } from '~/utils/court/courtFloor'
import { ballSpot, flownUntil, lineStrength, type BallRoute } from '~/utils/stage/stageBallRoute'
import { hitVar } from '~/utils/replay/hitColors'
import { motionFrameTime, useMotionPaint } from '~/composables/replay/useMotionPaint'
import { courtSeconds, createCourtSampler } from '~/utils/court/courtPlayback'
import type { MotionFrame } from '~/utils/replay/motionLayers'
import { shallowRef } from 'vue'
import { drawPlate, touchNow } from '~/utils/replay/replayOverlay'
import {
  curvePath,
  pointOnCurve,
  replayRoutes,
  routeAt,
  routeCurve,
  routeProgress,
} from '~/utils/replay/replayRoutes'
import {
  personLabel,
  touchIndexAt,
  type CourtSide,
  type ReplayPerson,
  type ReplayTouch,
} from '~/utils/replay/replayTouches'

/** The way of the ball on an upright court, in step with the picture. */
const props = withDefaults(
  defineProps<{
    clock: ReplayClock
    video?: HTMLVideoElement | null
    timeline?: readonly string[] | null
    paths: ReplayPath[]
    touches: ReplayTouch[]
    motionFrames?: MotionFrame[]
    chunk?: AnalysisFrameChunk | null
    sides?: ReadonlyMap<number, CourtSide>
    named?: ReadonlyMap<number, ReplayPerson>
    leftTeam?: string
    rightTeam?: string
    /** Kit colours as `#rrggbb`, for the canvas too. */
    colors?: Record<CourtSide, string>
    showOthers?: boolean
    showNames?: boolean
    fps?: number
    loading?: boolean
    /** The measured way of the ball, for the view in 3D. */
    route?: BallRoute | null
    /** It has half of the page; without a value it cannot be made larger. */
    large?: boolean | null
  }>(),
  {
    chunk: null,
    sides: () => new Map(),
    named: () => new Map(),
    leftTeam: '左隊',
    rightTeam: '右隊',
    colors: () => ({ left: '#3d8bff', right: '#ff6242' }),
    showOthers: true,
    showNames: true,
    fps: 60,
    loading: false,
    route: null,
    large: null,
  },
)
const emit = defineEmits<{ pick: [touch: ReplayTouch]; enlarge: [value: boolean] }>()

const touchById = computed(() => new Map(props.touches.map(touch => [touch.id, touch])))
const routes = computed(() =>
  replayRoutes(props.paths).map(route => ({
    ...route,
    touch: touchById.value.get(route.startId) ?? null,
    end: touchById.value.get(route.endId) ?? null,
    curve: routeCurve(
      courtFloorPoint(route.from, 'upright'),
      courtFloorPoint(route.to, 'upright'),
      route.index,
    ),
  })),
)
// These two change only from touch to touch, so the drawing below is not built again per frame.
const focus = computed(() => routeAt(routes.value, props.clock.frame.value))
const touchIndex = computed(() => Math.max(0, touchIndexAt(props.touches, props.clock.frame.value)))
const touch = computed(() => props.touches[touchIndex.value] ?? null)
/** Long rallies: only what was just played and what comes. */
const shown = computed(() =>
  routes.value
    .map((route, index) => ({ route, index }))
    .filter(({ index }) => index >= focus.value - 3 && index <= focus.value + 1),
)

/* Three places to look from; from the first two the court can be turned by hand. */
const VIEWS = [
  { value: 'back', label: '後方' },
  { value: 'side', label: '側面' },
  { value: 'top', label: '俯視' },
]
const chosen = useLocalStorage('vollyai-court-from', 'side', { initOnMounted: true })
const measured = computed(() => props.route?.kind === 'space')
const inSpace = computed(() => chosen.value !== 'top' && measured.value)
const nameOf = (value: string): OrbitName => (value === 'side' ? 'side' : 'back')
/** Not reactive: it changes with every move of the hand, and only the canvas needs to know. */
let orbit: Orbit = ORBITS.side
const byHand = ref(false)
const view3d = computed({
  get: () => (measured.value ? (byHand.value && inSpace.value ? '' : chosen.value) : 'top'),
  set: value => {
    const from = orbit
    const already = inSpace.value
    chosen.value = value
    byHand.value = false
    if (value === 'top') running?.stop()
    else swing(already ? from : { ...ORBITS[nameOf(value)], height: 88 })
  },
})
let running: ReturnType<typeof animate> | null = null
function swing(from: Orbit) {
  running?.stop()
  const to = ORBITS[nameOf(chosen.value)]
  // The short way round.
  const turn = ((to.turn - from.turn + 540) % 360) - 180
  running = animate(0, 1, {
    duration: 0.6,
    ease: [0.3, 0, 0.2, 1],
    onUpdate: at => {
      orbit = {
        turn: from.turn + turn * at,
        height: from.height + (to.height - from.height) * at,
        zoom: from.zoom + (to.zoom - from.zoom) * at,
      }
      invalidate()
    },
  })
}
const fingers = new Map<number, { x: number; y: number }>()
const spread = () => {
  const [one, two] = [...fingers.values()]
  return one && two ? Math.hypot(one.x - two.x, one.y - two.y) : 0
}
function grab(event: PointerEvent) {
  if (!inSpace.value) return
  running?.stop()
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
}
function drag(event: PointerEvent) {
  const before = fingers.get(event.pointerId)
  if (!before) return
  const wide = spread()
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (wide) orbit = zoomOrbit(orbit, spread() / wide)
  else orbit = turnOrbit(orbit, event.clientX - before.x, event.clientY - before.y)
  byHand.value = true
  invalidate()
}
const release = (event: PointerEvent) => fingers.delete(event.pointerId)
function wheel(event: WheelEvent) {
  if (!inSpace.value) return
  event.preventDefault()
  running?.stop()
  orbit = zoomOrbit(orbit, Math.exp(-event.deltaY * 0.0025))
  byHand.value = true
  invalidate()
}
function turnByKey(event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-20, 0],
    ArrowRight: [20, 0],
    ArrowUp: [0, 20],
    ArrowDown: [0, -20],
  }
  const by = moves[event.key]
  if (!by || !inSpace.value) return
  event.preventDefault()
  event.stopPropagation()
  running?.stop()
  orbit = turnOrbit(orbit, ...by)
  byHand.value = true
  invalidate()
}
function reset() {
  byHand.value = false
  swing(orbit)
}

function step(by: -1 | 1) {
  const next = props.touches[touchIndex.value + by]
  if (next) emit('pick', next)
}

/* Players, ball and plates move with every picture: a canvas costs no layout. */
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = ref({ width: 0, height: 0 })
const sampleCourt = createCourtSampler()
const fitted = computed(() =>
  fitDistance(ORBITS[nameOf(chosen.value)], size.value.width, size.value.height),
)
const invalidate = useMotionPaint({
  video: () => props.video,
  continuous: () => measured.value && size.value.width > 0 && size.value.height > 0,
  paint: draw,
})
let stopWaiting: (() => void) | undefined
onBeforeUnmount(() => stopWaiting?.())
const studio = shallowRef<typeof import('~/lib/twin/renderer').courtView>()
watch(
  inSpace,
  value => {
    if (value && !studio.value && import.meta.client)
      void import('~/lib/twin/renderer')
        .then(module => {
          studio.value = module.courtView
          stopWaiting = module.onDressed(() => invalidate())
          invalidate()
        })
        .catch(() => {})
  },
  { immediate: true },
)
const view = courtFloorViewBox('upright')

function draw() {
  const element = canvas.value
  const { width, height } = size.value
  const context = width ? element?.getContext('2d') : null
  if (!element || !context) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  const frame = props.clock.frame.value
  const atFrame = motionFrameTime(props.video, frame, props.timeline, props.fps)
  const seconds = courtSeconds(frame, atFrame, props.clock.seconds.value, props.timeline, props.fps)
  const tracks = sampleCourt(props.chunk, frame, atFrame, props.sides)
  if (inSpace.value && props.route) {
    const hitter = touchNow(props.touches, props.clock.frame.value, props.fps)?.trackId
    const camera = orbitCamera(orbit, width, height, fitted.value)
    const players = tracks
      .filter(player => props.showOthers || player.trackId === hitter)
      .map(player => ({
        ...courtSpot(player),
        trackId: player.trackId,
        jersey: props.named.get(player.trackId)?.jersey,
        color: props.colors[player.side],
        active: player.trackId === hitter,
      }))
    const rendered =
      studio.value?.(
        context,
        width,
        height,
        camera,
        players,
        props.motionFrames ?? [],
        frame,
        props.touches,
        ballSpot(props.route, seconds),
        'rail',
        atFrame,
      ) ?? false
    drawBallCourt(context, {
      route: props.route,
      at: seconds,
      camera,
      rendered,
      names: { left: props.leftTeam, right: props.rightTeam },
      left: props.colors.left,
      right: props.colors.right,
      players: rendered ? [] : players,
      showNumbers: props.showNames,
      size: Math.min(1.7, Math.max(0.9, Math.min(width, height) / 330)),
    })
    return
  }
  const scale = Math.min(width / view.width, height / view.height)
  const left = (width - view.width * scale) / 2
  const top = (height - view.height * scale) / 2
  const at = (point: { x: number; y: number }) => ({
    x: left + (point.x - view.x) * scale,
    y: top + (point.y - view.y) * scale,
  })
  const route = routes.value[focus.value]
  const now = touchNow(props.touches, frame, props.fps)
  const hitter = now?.trackId ?? route?.touch?.trackId ?? null

  const markerSize = Math.min(1.35, Math.max(0.8, scale * 4))
  const figures = tracks.toSorted(
    (a, b) => Number(a.trackId === hitter) - Number(b.trackId === hitter),
  )
  for (const player of figures) {
    const plays = player.trackId === hitter
    if (!props.showOthers && !plays) continue
    const place = at(courtFloorPoint(player, 'upright'))
    const person = props.named.get(player.trackId) ?? (plays ? (now?.person ?? null) : null)
    drawCourtFigure(
      context,
      place,
      {
        color: props.colors[player.side],
        active: plays,
        jersey: props.showNames ? person?.jersey : null,
      },
      markerSize,
    )
  }
  if (measured.value && props.route) {
    drawFromAbove(context, props.route, seconds, spot =>
      at(
        courtFloorPoint(
          { x: spot.x / (HALF_LENGTH * 2) + 0.5, y: 0.5 - spot.y / (HALF_WIDTH * 2) },
          'upright',
        ),
      ),
    )
    return
  }
  if (!route) return

  if (props.showNames)
    for (const [end, point, place] of [
      [route.touch, route.curve.from, -1],
      [route.end, route.curve.to, 1],
    ] as const) {
      if (!end || (!end.person && !end.landing)) continue
      const spot = at(point)
      drawPlate(
        context,
        {
          number: end.person?.jersey,
          name: end.landing ? end.label : end.person?.name,
          edge: end.side ? props.colors[end.side] : '#98a2ae',
        },
        (plateWidth, plateHeight) => {
          // Away from the route: behind its start, beyond its end.
          const down = (route.curve.to.y > route.curve.from.y ? 1 : -1) * place
          return {
            x: Math.max(2, Math.min(width - plateWidth - 2, spot.x - plateWidth / 2)),
            y: Math.max(
              2,
              Math.min(
                height - plateHeight - 2,
                spot.y + down * (plateHeight / 2 + 15) - plateHeight / 2,
              ),
            ),
          }
        },
        12,
      )
    }

  const progress = routeProgress(route, atFrame)
  for (const [behind, radius, alpha] of [
    [0.09, 3, 0.25],
    [0.045, 4, 0.5],
    [0, 6.5, 1],
  ] as const) {
    const { x, y } = at(pointOnCurve(route.curve, Math.max(0, progress - behind)))
    context.globalAlpha = alpha
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fillStyle = '#f7cf47'
    context.fill()
  }
  context.globalAlpha = 1
}

/** The measured way of the ball without its height. Every flight has the colour of its hit. */
function drawFromAbove(
  context: CanvasRenderingContext2D,
  route: BallRoute,
  seconds: number,
  place: (spot: { x: number; y: number }) => { x: number; y: number },
) {
  const flights = flownUntil(route, seconds)
  const newest = lineStrength(route, seconds)
  flights.forEach((spots, index) => {
    const age = flights.length - 1 - index
    const hit = props.touches.findLast(item => item.seconds <= route.stops[index]!.at + 0.02)
    context.strokeStyle = hitColor(hit?.group)
    context.globalAlpha = age ? Math.max(0.16, 0.5 - age * 0.12) : 0.2 + 0.8 * newest
    context.lineWidth = age ? 2 : 3
    for (const stretch of stretches(spots)) {
      context.setLineDash(stretch.guessed ? [5, 5] : [])
      context.beginPath()
      for (const spot of stretch.spots) {
        const { x, y } = place(spot)
        context.lineTo(x, y)
      }
      context.stroke()
    }
    context.setLineDash([])
    const { x, y } = place(spots[0]!)
    context.beginPath()
    context.arc(x, y, 4, 0, Math.PI * 2)
    context.fillStyle = hitColor(hit?.group)
    context.fill()
  })
  context.globalAlpha = 1
  const down = route.landing && seconds >= route.landing.at ? place(route.landing) : null
  if (down) {
    context.beginPath()
    context.arc(down.x, down.y, 9, 0, Math.PI * 2)
    context.strokeStyle = '#f7cf47'
    context.lineWidth = 2
    context.stroke()
    context.fillStyle = '#ffffff'
    context.font = "600 12px 'Noto Sans TC Variable', system-ui, sans-serif"
    context.fillText('落點', down.x + 13, down.y)
  }
  const ball = ballSpot(route, seconds)
  if (!ball) return
  const { x, y } = place(ball)
  context.beginPath()
  // A little larger while it is high, as it would be from above.
  context.arc(x, y, 5.5 + Math.min(4, ball.z * 0.7), 0, Math.PI * 2)
  context.globalAlpha = ball.strength
  context.fillStyle = ball.guessed ? '#f7cf4740' : '#f7cf47'
  context.fill()
  if (ball.guessed) {
    context.strokeStyle = '#f7cf47'
    context.lineWidth = 2
    context.stroke()
  }
  context.globalAlpha = 1
}

let observer: ResizeObserver | null = null
function measure() {
  const element = canvas.value
  if (!element?.clientWidth || !element.clientHeight) {
    size.value = { width: 0, height: 0 }
    return
  }
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  size.value = { width: element.clientWidth, height: element.clientHeight }
  element.width = Math.round(element.clientWidth * ratio)
  element.height = Math.round(element.clientHeight * ratio)
  invalidate()
}
watch(
  () => [
    routes.value,
    props.clock.frame.value,
    props.clock.seconds.value,
    props.timeline,
    props.fps,
    props.chunk,
    props.motionFrames,
    props.sides,
    props.named,
    props.colors,
    props.showOthers,
    props.showNames,
    inSpace.value,
    props.route,
  ],
  invalidate,
  { flush: 'post' },
)
onMounted(() => {
  orbit = ORBITS[nameOf(chosen.value)]
  measure()
  void document.fonts?.ready.then(invalidate)
  if (typeof ResizeObserver === 'undefined' || !canvas.value) return
  observer = new ResizeObserver(measure)
  observer.observe(canvas.value)
})
onBeforeUnmount(() => {
  running?.stop()
  observer?.disconnect()
})
</script>

<template>
  <section class="court-view" aria-label="球路">
    <header class="court-view__head">
      <UiIconButton label="上一球" :disabled="touchIndex <= 0" @click="step(-1)"
        ><ChevronLeft :size="20"
      /></UiIconButton>
      <div class="court-view__touch">
        <template v-if="touch">
          <strong
            ><i :style="{ background: hitVar(touch.group) }" />{{ touch.label
            }}<small>{{ touch.index + 1 }} / {{ touches.length }}</small></strong
          >
          <span v-if="!touch.landing">{{ personLabel(touch.person) ?? '球員未辨識' }}</span>
        </template>
        <strong v-else>球路</strong>
      </div>
      <UiIconButton label="下一球" :disabled="touchIndex >= touches.length - 1" @click="step(1)"
        ><ChevronRight :size="20"
      /></UiIconButton>
    </header>
    <div class="court-view__view">
      <UiTabs v-if="measured" v-model="view3d" as="filter" :options="VIEWS" aria-label="從哪裡看" />
      <p v-else-if="!loading">這球沒有立體球路，畫的是擊球者之間的連線</p>
      <UiIconButton
        v-if="large !== null"
        :label="large ? '縮小球場' : '放大球場'"
        @click="emit('enlarge', !large)"
        ><Minimize2 v-if="large" :size="18" /><Maximize2 v-else :size="18"
      /></UiIconButton>
    </div>
    <CourtFloor
      class="court-view__floor"
      :class="{ space: inSpace }"
      orientation="upright"
      draw
      :left-team="leftTeam"
      :right-team="rightTeam"
      :left-color="colors.left"
      :right-color="colors.right"
      label="球路，左隊在下方"
    >
      <template v-if="!measured" #default="{ px }">
        <g
          v-for="{ route, index } in shown"
          :key="route.id"
          class="court-path"
          :class="{ focused: index === focus }"
          :style="{ color: hitVar(route.touch?.group) }"
          role="button"
          tabindex="0"
          :aria-label="`第 ${index + 1} 條球路，${route.touch?.label ?? '擊球'}`"
          @click="route.touch && emit('pick', route.touch)"
          @keydown.enter.space.prevent="route.touch && emit('pick', route.touch)"
        >
          <path class="court-path__curve" :d="curvePath(route.curve)" pathLength="1" />
          <path
            class="court-path__hit-target"
            :d="curvePath(route.curve)"
            :stroke-width="px(34)"
            aria-hidden="true"
          />
          <circle
            class="court-path__start"
            :cx="route.curve.from.x"
            :cy="route.curve.from.y"
            :r="px(4)"
          />
          <circle
            class="court-path__end"
            :cx="route.curve.to.x"
            :cy="route.curve.to.y"
            :r="px(4)"
            :stroke-width="px(2)"
          />
        </g>
      </template>
      <template #over>
        <canvas
          ref="canvas"
          class="court-view__canvas"
          :class="{ turns: inSpace }"
          :tabindex="inSpace ? 0 : undefined"
          :role="inSpace ? 'img' : undefined"
          :aria-hidden="!inSpace"
          aria-label="立體球路，方向鍵可以轉動"
          @pointerdown="grab"
          @pointermove="drag"
          @pointerup="release"
          @pointercancel="release"
          @wheel="wheel"
          @dblclick="reset"
          @keydown="turnByKey"
        />
        <p v-if="inSpace && !byHand" class="court-view__hint">拖曳旋轉<span> · 滾輪縮放</span></p>
        <p v-if="!routes.length && !loading && !measured" class="court-view__empty">
          只有一次擊球，連不成線
        </p>
      </template>
    </CourtFloor>
  </section>
</template>

<style scoped>
.court-view {
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-rows: 56px auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
  background: var(--court-out);
  color: var(--text);
}
.court-view__head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  padding: 0 var(--s1);
  border-bottom: 1px solid var(--line);
}
.court-view__touch {
  min-width: 0;
  display: grid;
  justify-items: center;
}
.court-view__touch strong {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  line-height: 1.35;
}
.court-view__touch i {
  width: 8px;
  height: 8px;
  align-self: center;
  border-radius: 50%;
}
.court-view__touch small {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight);
}
.court-view__touch span {
  max-width: 100%;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.court-view__view {
  min-height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s1);
  padding: var(--s1) var(--s2) 0;
}
.court-view__view p {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-xs);
  line-height: 1.4;
  text-align: center;
}
@media (hover: none) {
  .court-view__hint span {
    display: none;
  }
}
/* On a phone the touch and the place to look from share one line; the court gets the rest. */
@media (max-width: 760px) {
  .court-view {
    grid-template-rows: 50px minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .court-view__view {
    min-height: 0;
    padding: 0 var(--s2);
    border-bottom: 1px solid var(--line);
  }
  .court-view__view p {
    max-width: 130px;
  }
  .court-view__floor {
    grid-column: 1 / -1;
  }
}
/* The flat floor and its names make room for the ones in 3D. */
.court-view__floor.space :deep(svg),
.court-view__floor.space :deep(.court-floor__names) {
  visibility: hidden;
}
.court-view__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.court-view__canvas.turns {
  cursor: grab;
  pointer-events: auto;
  touch-action: none;
}
.court-view__canvas.turns:active {
  cursor: grabbing;
}
.court-view__canvas:focus-visible {
  outline-offset: -3px;
}
.court-view__hint {
  position: absolute;
  right: 0;
  bottom: var(--s2);
  left: 0;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-xs);
  pointer-events: none;
  text-align: center;
}
/* A low court reaches down to where the hint would be. */
@media (max-height: 640px) {
  .court-view__hint {
    display: none;
  }
}
.court-view__empty {
  position: absolute;
  inset: auto 0 50%;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
  text-align: center;
}
.court-path {
  opacity: 0.3;
  cursor: pointer;
  transition: opacity var(--t-base) ease-out;
}
.court-path.focused {
  opacity: 1;
}
.court-path__curve {
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-width: calc(2 * var(--px));
}
.court-path.focused .court-path__curve {
  stroke-width: calc(3 * var(--px));
}
.court-path__hit-target {
  fill: none;
  stroke: transparent;
}
.court-path__start {
  fill: currentColor;
}
.court-path__end {
  fill: var(--court-floor);
  stroke: currentColor;
}
.court-path:focus-visible {
  outline: none;
}
.court-path:focus-visible .court-path__curve {
  stroke: var(--focus);
}
@media (prefers-reduced-motion: no-preference) {
  .court-path.focused .court-path__curve {
    stroke-dasharray: 1;
    animation: court-path-draw var(--t-slow) var(--ease-out);
  }
}
@keyframes court-path-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
</style>
