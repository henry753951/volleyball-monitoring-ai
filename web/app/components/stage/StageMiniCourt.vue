<script setup lang="ts">
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { followCamera } from '~/lib/court/ballCamera'
import { projector, HALF_LENGTH, HALF_WIDTH, type CourtCamera } from '~/lib/court/courtCamera'
import type { SpeedReading } from '~/utils/replay/hitSpeed'
import type { TeamColors } from '~/lib/stage/stageLink'
import { drawBallCourt } from '~/utils/court/ballCourtDrawing'
import {
  programmeBall,
  motionPanels,
  type MotionFrame,
  type MotionOptions,
} from '~/utils/replay/motionLayers'
import type { StageCloseUp } from '~/utils/stage/stageCloseUp'
import { ballRoute } from '~/utils/stage/stageBallRoute'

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
  /** The camera walks around the court with the ball. */
  turning?: boolean
  /** The picture on screen; read here, so that nobody else renders for it. */
  sample?: () => MotionFrame | undefined
  speedArc?: SpeedReading['samples']
  settings: MotionOptions
  showBall: boolean
  highlight?: StageCloseUp | null
  over?: boolean
  corner: 'left' | 'right'
  edge: 'top' | 'bottom'
}>()
const emit = defineEmits<{ ready: [available: boolean] }>()
/** The last decoded frame may precede the clip boundary by one frame. A
 * shortened reel must never reveal a later landing from the full rally. */
function courtTime() {
  const at = props.clock.at
  const down = route.value?.landing
  return props.over && down && down.at >= at && down.at - at <= 0.05 ? down.at : at
}
const readout = computed(() => {
  const { settings, showBall } = props
  const sample = props.sample?.()
  if (
    !settings.phase &&
    !settings.info &&
    !settings.ballHeight &&
    !settings.ballXYZ &&
    !settings.group
  )
    return []
  const down = route.value?.landing
  if (down && courtTime() >= down.at)
    return settings.phase || settings.info ? [['', down.guessed ? '推估落點' : '落地']] : []
  if (props.over) return settings.phase || settings.info ? [['', '死球']] : []
  const rows = sample ? programmeBall(motionPanels(sample, null, settings, showBall)) : []
  if (settings.phase && !rows.some(([key]) => !key)) {
    const path = route.value
    const start = path?.stops[0]?.at
    const end = path?.landing?.at ?? path?.track?.at(-1)?.at
    if (
      start != null &&
      end != null &&
      props.clock.at >= start &&
      props.clock.at < end &&
      !settings.ballHeight
    )
      rows.unshift(['', '飛行中'])
  }
  return rows
})

// Reserve the maximum footprint once. Scaling the contents instead of the
// layout keeps the score and the other callouts still through a slow replay.
const lift = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const scale = computed(() => {
  const base = 1 / 1.2
  const { highlight } = props
  if (!highlight || highlight.slow) return base
  // It grows while the film follows the ball, and is back in place for the result.
  const { back, dead, end } = highlight.script
  const at = Math.max(highlight.at, highlight.script.decide)
  const enter = lift((at - back) / Math.max(0.2, dead - back))
  return base + (1 - base) * enter * (1 - lift((at - dead) / Math.max(0.2, end - dead)))
})

const WIDTH = 560
const HEIGHT = 330
const SIDE: CourtCamera = {
  turn: 0,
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
// The fallback HUD owns the readout when the layout cannot place the mini court.
const visible = ref(false)
watch(
  canvas,
  (element, _old, cleanup) => {
    const place = element?.closest<HTMLElement>('.place')
    if (!element || !element.getContext('2d')) {
      visible.value = false
      emit('ready', false)
      return
    }
    const sync = () => {
      visible.value = place?.style.visibility !== 'hidden'
      emit('ready', visible.value)
    }
    sync()
    if (place) {
      const observer = new MutationObserver(sync)
      observer.observe(place, { attributes: true, attributeFilter: ['style'] })
      cleanup(() => observer.disconnect())
    }
  },
  { flush: 'post' },
)
let frame = 0
let drawnAt = -1
/** The ball is still in the air. A court of a picture that nobody sees does not count. */
useStageGate().busy(() => {
  const end = route.value?.landing?.at ?? route.value?.track?.at(-1)?.at
  return (
    visible.value &&
    !props.over &&
    end !== undefined &&
    props.clock.at < end - 0.05 &&
    Boolean(canvas.value && !canvas.value.closest('.hidden, .waiting'))
  )
})

function draw() {
  const context = canvas.value?.getContext('2d')
  const path = route.value
  if (!context || !path) return
  const at = courtTime()
  drawnAt = at
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, WIDTH, HEIGHT)
  const [left, right] = props.turned
    ? [props.colors.away, props.colors.home]
    : [props.colors.home, props.colors.away]
  const camera = followCamera(path, at, SIDE, props.turning)
  const project = projector(camera)
  // The canvas includes space for camera motion below the court. Anchor the status
  // to the projected near baseline, in canvas proportions for all three sizes.
  const edge = Math.max(
    ...[-HALF_LENGTH, HALF_LENGTH].map(x => project({ x, y: -HALF_WIDTH })?.y ?? 0),
  )
  const picture = canvas.value?.parentElement
  const landing = path.landing && at >= path.landing.at ? project({ ...path.landing, z: 0 }) : null
  const bottom = Math.max(edge, landing ? landing.y + 13 : 0)
  const offset = Math.min(100, (Math.round(bottom + 9) / HEIGHT) * 100).toFixed(1) + '%'
  if (picture && picture.style.getPropertyValue('--edge') !== offset)
    picture.style.setProperty('--edge', offset)
  drawBallCourt(context, {
    route: path,
    at,
    camera,
    speedArc: props.speedArc,
    glass: true,
    size: 1.25,
    left,
    right,
  })
}
function tick() {
  if (visible.value && courtTime() !== drawnAt) draw()
  frame = requestAnimationFrame(tick)
}
watch(
  [
    route,
    () => props.speedArc,
    () => props.colors,
    () => props.turned,
    () => props.turning,
    canvas,
  ],
  draw,
  {
    flush: 'post',
  },
)
onMounted(tick)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  emit('ready', false)
})
</script>

<template>
  <figure v-if="route" class="mini">
    <div class="picture" :style="{ transformOrigin: corner + ' ' + edge, '--scale': scale }">
      <div class="court-image">
        <canvas ref="canvas" :width="WIDTH" :height="HEIGHT" aria-hidden="true" />
        <Transition name="readout">
          <div v-if="visible && readout.length" class="readout" data-copy="text">
            <span v-for="([label, value], i) in readout" :key="i">
              <span v-if="label" class="label">{{ label }}</span>
              <b>{{ value }}</b>
            </span>
          </div>
        </Transition>
      </div>
    </div>
  </figure>
</template>

<style scoped>
.mini {
  width: 528px;
  margin: 0;
  pointer-events: none;
}
.mini.small {
  width: 396px;
}
.mini.large {
  width: 720px;
}
.picture {
  position: relative;
  transform: scale(var(--scale));
  padding-bottom: 44px;
}
.court-image {
  position: relative;
}
.mini canvas {
  width: 100%;
  display: block;
  filter: drop-shadow(0 2px 5px #000a);
}
.readout-enter-active,
.readout-leave-active {
  transition: opacity 180ms ease;
}
.readout-enter-from,
.readout-leave-to {
  opacity: 0;
}
.readout {
  position: absolute;
  top: var(--edge, 82%);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  white-space: nowrap;
  border-radius: 6px;
  padding: 6px 16px;
  background: rgb(10 15 21 / 86%);
  color: white;
  font-size: 27px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.readout > span + span {
  margin-left: 14px;
  padding-left: 14px;
  border-left: 1px solid #ffffff52;
}
.label {
  margin-right: 10px;
  color: #dee4eb;
  font-size: 0.93em;
}
.readout b {
  font-weight: 650;
}
.readout .label + b {
  color: #ffe58a;
}
@media (prefers-reduced-motion: reduce) {
  .picture {
    transform: scale(0.833333);
  }
}
</style>
