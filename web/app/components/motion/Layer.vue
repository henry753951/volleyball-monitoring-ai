<script setup lang="ts">
import { drawingWidth, smallScreen } from '~/utils/app/smallScreen'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'
import { tieBall } from '~/lib/twin/tie'
import { useMotionPaint, motionFrameTime } from '~/composables/replay/useMotionPaint'
import { closeUpAt, evenClock, type StageCloseUp } from '~/utils/stage/stageCloseUp'
import type { RallyHighlight } from '~/utils/replay/rallyHighlight'
import { drawAnnotations } from '~/lib/twin/annotations'
import { useMotionMedia, type SegmentMedia } from '~/composables/replay/useMotionMedia'
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { stablePose, type Edit } from '~/lib/twin/refine'
import { Move, X, MoveDiagonal2 } from 'lucide-vue-next'
import { rallyCrop, steadied } from '~/lib/twin/cameraPlan'
import { followCrop, followEntry, frameFollow } from '~/lib/twin/framing'
import { filmImpact } from '~/lib/twin/impact'
import type { HeroMark } from '~/lib/twin/aura'
import type { BroadcastView } from '~/lib/twin/renderer'
import type { Kits } from '~/lib/twin/signs'
import { film } from '~/lib/twin/graphics'
import { chunkAt, videoBall } from '~/lib/twin/tracks'
import { useElementSize, useEventListener, usePreferredReducedMotion } from '@vueuse/core'
import {
  motionEnabled,
  motionFocus,
  motionPerson,
  motionPanels,
  programmePanels,
  needsSegments,
  type MotionOptions,
  type MotionScope,
  type MotionFrame,
  type MotionMedia,
} from '~/utils/replay/motionLayers'
import { HALF_LENGTH, HALF_WIDTH } from '~/lib/court/courtCamera'
import { drawBallCourt } from '~/utils/court/ballCourtDrawing'
import type { SpeedReading } from '~/utils/replay/hitSpeed'
import type { BallRoute } from '~/utils/stage/stageBallRoute'

/** How long a measured stretch can be seen, and how strong lines are on a picture 1920 wide. */
const SPEED_ARC_S = 1.4
const LINE_SIZE = 1.7
const LINES_STAY_S = 1.3
const HAND_REACH_M = 3
const props = defineProps<{
  scope: MotionScope
  runId: string | null
  /** A function when it changes with every picture: then only this layer follows, not its parent. */
  frame: number | (() => number)
  video: HTMLVideoElement | null
  hits: readonly {
    frame: number
    trackId: number | null
    person?: { jersey: string | null } | null
    side?: 'left' | 'right' | null
    group?: string
    label?: string
    ball?: { x: number; y: number } | null
    samples?: SpeedReading['samples']
  }[]
  focus?: number | null
  /** The way of the ball, the same as on every court. */
  route?: BallRoute | null
  /** Whom a replay is about, for the light and the name on the film. */
  hero?: HeroMark
  color?: string
  kits?: Kits
  announcing?: boolean
  ballOnCourt?: boolean
  /** Full image rectangle after the same crop used by drawImage, in canvas fractions. */
  paintFollow?: (
    ctx: CanvasRenderingContext2D,
    image: { x: number; y: number; width: number; height: number },
    frame: number,
  ) => void
  scoreCorner?: 'left' | 'right'
  highlight?: StageCloseUp | null
  prepareImpact?: boolean
  cameraShot?: StageCloseUp | null
  /** The highlight that may come next: its hall is set up before it begins. */
  upcoming?: RallyHighlight | null
  fps?: number
  suspended?: boolean
  wide?: boolean
  clipFrom?: number
  clipTo?: number
  timeline?: readonly string[] | null
  chunk?: AnalysisFrameChunk | null
  nearby?: readonly AnalysisFrameChunk[]
  inspect?: boolean
  forCourt?: boolean
  showBall?: boolean
  /** Instead of the view of the settings, for one passage. */
  view?: MotionOptions['view'] | null
}>()
const frameNow = computed(() => (typeof props.frame === 'function' ? props.frame() : props.frame))
const opts = useMotionSettings(props.scope)
const view = computed(() => (props.wide ? 'video' : (props.view ?? opts.value.view)))
const replaySettings = props.scope === 'coach' ? useReplayLayers() : null
const emit = defineEmits<{
  ready: [frames: MotionFrame[]]
  availability: [value: boolean | undefined]
  orbitReady: [value: boolean]
}>()
const enabled = computed(
  () => motionEnabled(opts.value) || !!props.view || !!props.highlight || !!props.cameraShot,
)
const preload = computed(
  () =>
    props.scope !== 'annotation' &&
    ((props.scope === 'coach' && !!props.inspect) ||
      (props.scope === 'coach' && !!opts.value.reprise && opts.value.reprise !== 'off') ||
      (((props.scope === 'stage' && opts.value.replays.length > 0) || props.forCourt) &&
        !dataSaverActive.value)),
)
const host = useTemplateRef<HTMLElement>('host')
const inset = useTemplateRef<HTMLCanvasElement>('inset')
const mini = useTwinWindow(host)
const miniSize = useElementSize(inset)
const floating = computed(() => view.value === 'window' && !props.highlight && !props.cameraShot)
const wideRenderer = shallowRef<typeof import('~/lib/twin/renderer').broadcast>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = useElementSize(canvas)
const { media: measured, status } = useMotionMedia<MotionMedia>(
  () => (enabled.value || preload.value ? props.runId : null),
  false,
  value => emit('availability', value),
)
const reduced = usePreferredReducedMotion()
const prepareCutout = computed(
  () =>
    !dataSaverActive.value &&
    // The outlines of a rally are tens of megabytes, for an edge that a phone hardly shows.
    !smallScreen() &&
    reduced.value !== 'reduce' &&
    (props.prepareImpact || !!props.highlight || !!props.cameraShot),
)
const { media: segments, status: segmentStatus } = useMotionMedia<SegmentMedia>(
  () => (prepareCutout.value || (enabled.value && needsSegments(opts.value)) ? props.runId : null),
  true,
)
usePictureZone('inset', () => {
  const b = mini.box.value
  return floating.value && media.value ? [{ x: b.left, y: b.top, width: b.w, height: b.h }] : []
})
/** As it is drawn: the ball is at the hand when it is touched. */
const media = computed(() => measured.value && tieBall(measured.value, props.hits))
watch(measured, m => emit('ready', m?.frames ?? []))
const followIn = followEntry()
watch([media, view, () => props.video], followIn.reset)
useEventListener(
  () => props.video,
  'seeking',
  () => followIn.seek(props.clipFrom ?? 0),
)
const info = ref('')
// Keep labels and raw analysis on the presented sample. Only geometry runs at display rate.
const selected = computed(() => {
  const m = media.value
  if (!m || m.runId !== props.runId || !m.frames[frameNow.value] || props.cameraShot) return null
  const id = motionFocus(props.hits, frameNow.value, props.highlight?.trackId ?? props.focus)
  const raw = motionPerson(m.frames, frameNow.value, id)
  const person = raw && opts.value.smooth ? stablePose(m.frames, frameNow.value, raw) : raw
  const contact = props.hits.find(q => q.trackId === id)
  return { id, person, contact }
})
const playerSide = computed(() => selected.value?.contact?.side)
const panels = computed(() => {
  const fr = media.value?.frames[frameNow.value]
  const who = selected.value
  if (!fr || !who || props.highlight || (props.wide && props.scope === 'stage')) return []
  const rows = motionPanels(
    fr,
    who.person,
    opts.value,
    props.showBall !== false,
    who.contact?.person?.jersey,
  )
  return programmePanels(rows, !!props.ballOnCourt, !!props.announcing, props.scope)
})
const insetReady = ref(false)
const orbitLack = shallowRef<typeof import('~/lib/twin/renderer').orbitLack>()
const hitFrame = computed(() => props.highlight?.hitFrame)
const hitTrack = computed(() => props.highlight?.trackId)
const hitScript = computed(() => props.highlight?.script)
const hitBlock = computed(() => props.highlight?.block)
const hitChunk = computed(() =>
  hitFrame.value == null ? null : (chunkAt(props.nearby, hitFrame.value) ?? props.chunk),
)
const shotCheck = computed(() => {
  const m = media.value
  const script = hitScript.value
  if (!m || hitFrame.value == null || !script || !orbitLack.value) return 'loading'
  const hit = props.hits.find(h => h.frame === hitFrame.value && h.trackId === hitTrack.value)
  if (!hit) return 'nobody'
  const block = hitBlock.value
  const winningBlock =
    block && script.decide > script.hit
      ? {
          flight: { trackId: hit.trackId, hitFrame: hit.frame, block },
          contact: props.hits.find(h => h.frame === block.frame && h.trackId === block.trackId),
        }
      : null
  return orbitLack.value(m, hit, hitChunk.value, reduced.value === 'reduce', winningBlock)
})
watch(shotCheck, lack => emit('orbitReady', lack === null))

const renderer = shallowRef<typeof import('~/lib/twin/renderer').render>()
const rehearse = shallowRef<typeof import('~/lib/twin/renderer').rehearse>()
/** The players are dressed one after the other; a picture that stands still is drawn again then. */
let stopWaiting: (() => void) | undefined
onBeforeUnmount(() => stopWaiting?.())
const virtualView = computed(
  () => !!props.highlight || view.value === 'figure' || view.value === 'split',
)
watchEffect(() => {
  if (
    !import.meta.client ||
    !media.value ||
    !(virtualView.value || floating.value || preload.value) ||
    renderer.value
  )
    return
  void import('~/lib/twin/renderer')
    .then(module => {
      renderer.value = module.render
      wideRenderer.value = module.broadcast
      orbitLack.value = module.orbitLack
      rehearse.value = module.rehearse
      stopWaiting = module.onDressed(() => {
        invalidate()
        prepare()
      })
    })
    .catch(() => {
      /* Keep Canvas 2D available offline. */
    })
})
const hint = computed(() =>
  props.scope === 'stage' || props.highlight || props.cameraShot
    ? ''
    : status.value || segmentStatus.value,
)
const evenTime = evenClock()
/** The script says where the film is held, so the clock may be read as often as the screen is drawn. */
const sampleShot = (shot: StageCloseUp, frameTime: number): Edit => ({
  ...shot,
  at: props.video ? evenTime(shot, props.video) : shot.at,
  frameTime,
})
/**
 * At a touch the ball is put into the hands of the figure, so its line has to go there as well. The
 * same way as on every court, with the places that the figures give it.
 */
const drawnRoute = computed<BallRoute | null>(() => {
  const { route, fps = 60 } = props
  const frames = media.value?.frames
  if (route?.kind !== 'space' || !route.track || !frames) return null
  const inHand = <T extends { at: number; x: number; y: number; z: number }>(spot: T): T => {
    const ball = frames[Math.round(spot.at * fps)]?.ball
    if (!ball) return spot
    const [x, y, z] = [ball[0]! - HALF_LENGTH, HALF_WIDTH - ball[1]!, Math.max(0, ball[2]!)]
    return Math.hypot(x - spot.x, y - spot.y, z - spot.z) < HAND_REACH_M
      ? { ...spot, x, y, z }
      : spot
  }
  return { ...route, track: route.track.map(inHand), stops: route.stops.map(inHand) }
})
/** How the hall was last seen where it fills the picture: words are put beside its players. */
let hall: BroadcastView | null = null
/** The virtual court with the way of the ball in it. */
function drawWide(
  ...[context, width, height, media_, index, at, hits, kits, ...rest]: Parameters<
    typeof import('~/lib/twin/renderer').broadcast
  >
) {
  const view = wideRenderer.value?.(context, width, height, media_, index, at, hits, kits, ...rest)
  if (!view) return null
  const route = drawnRoute.value
  if (!route || props.showBall === false) return view
  const seconds = at / (props.fps ?? 60)
  // Then the picture belongs to the player who made the point.
  if (route.landing && seconds > route.landing.at + LINES_STAY_S) return view
  const hit = props.hits.findLast(item => item.frame <= at)
  const samples = hit && at - hit.frame < SPEED_ARC_S * (props.fps ?? 60) ? hit.samples : undefined
  context.save()
  context.scale(width / view.width, height / view.height)
  drawBallCourt(context, {
    route,
    speedArc: samples,
    at: seconds,
    camera: view.camera,
    rendered: true,
    size: LINE_SIZE,
    left: kits?.left ?? '',
    right: kits?.right ?? '',
  })
  context.restore()
  return view
}
const goalOf = (edit: Edit) =>
  props.hits.find(q => q.frame === edit.flightEndFrame)?.ball ??
  videoBall(props.nearby ?? props.chunk, edit.flightEndFrame)
/** Everything that a picture of a highlight is made of. */
function shotOptions(
  media: MotionMedia,
  edit: Edit,
  index: number,
  at: number,
  seen: Pick<Parameters<typeof import('~/lib/twin/renderer').render>[3], 'seg' | 'imageBall'> = {},
) {
  const pieces = props.nearby ?? props.chunk
  const hit = props.hits
    .filter(q => q.trackId === edit.trackId)
    .sort((a, b) => Math.abs(a.frame - edit.hitFrame) - Math.abs(b.frame - edit.hitFrame))[0]
  return {
    media,
    chunk: props.chunk,
    nearby: props.nearby,
    index,
    frameTime: at,
    edit,
    hit,
    blocker: edit.block
      ? props.hits.find(
          q =>
            q.frame === edit.block?.frame &&
            q.trackId === edit.block.trackId &&
            q.group === 'block',
        )
      : undefined,
    kits: props.kits,
    color: props.color ?? '#29b18c',
    track: edit.trackId,
    video: props.video,
    mode: opts.value,
    ball: props.showBall !== false,
    reduced: reduced.value === 'reduce',
    ...seen,
    hero: props.hero,
    destination: goalOf(edit),
    landing: edit.landed
      ? (videoBall(pieces, edit.flightEndFrame) ??
        props.hits.find(q => q.frame === edit.flightEndFrame)?.ball ??
        undefined)
      : undefined,
  }
}
const rehearsed = new WeakSet<object>()
let soon: ReturnType<typeof setTimeout> | undefined
/** The hall of the next highlight, drawn once behind the scenes as soon as everything is there. */
function prepare() {
  clearTimeout(soon)
  soon = setTimeout(() => {
    const { upcoming, video } = props
    const run = media.value
    if (!upcoming?.twin || rehearsed.has(upcoming.script) || props.highlight) return
    if (!rehearse.value || !run || run.runId !== props.runId || !video?.videoWidth) return
    const { script, hitFrame, fps = 60 } = upcoming
    const end = Math.min(
      run.frames.length - 1,
      Math.round(hitFrame + (script.dead - script.hit) * fps),
    )
    // The way of the camera is planned here as well, and for that all of the analysis is needed.
    if (!chunkAt(props.nearby, end) || !chunkAt(props.nearby, hitFrame)) return
    const edit = closeUpAt(upcoming, upcoming.script.last, { struck: true })
    const index = upcoming.block?.frame ?? upcoming.hitFrame
    const options = { ...shotOptions(run, edit, index, index), edit }
    if (rehearse.value(STAGE_WIDTH, STAGE_HEIGHT, options)) rehearsed.add(upcoming.script)
  }, 60)
}
watch([() => props.upcoming, media, rehearse, () => props.nearby, () => props.video], prepare)
onBeforeUnmount(() => clearTimeout(soon))
function paint() {
  if (props.suspended) return
  const c = canvas.value,
    ctx = c?.getContext('2d')
  if (!c || !ctx) return
  // During a seek the browser can briefly drop to HAVE_METADATA. Hold the
  // previous composite until the camera frame arrives instead of cutting to full 3D.
  if (
    (props.highlight || props.cameraShot || opts.value.view === 'split') &&
    props.video &&
    (props.video.seeking || props.video.readyState < 2)
  )
    return
  const ratio = Math.min(
    2,
    window.devicePixelRatio || 1,
    drawingWidth() / Math.max(1, size.width.value),
  )
  const w = Math.round(size.width.value * ratio),
    h = Math.round(size.height.value * ratio)
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (info.value) info.value = ''
  if (!floating.value || !media.value) insetReady.value = false

  const m = media.value,
    idx = frameNow.value,
    o =
      floating.value || view.value !== opts.value.view
        ? { ...opts.value, view: floating.value ? ('video' as const) : view.value }
        : opts.value
  if (
    !m ||
    !w ||
    !h ||
    !enabled.value ||
    m.runId !== props.runId ||
    (props.wide && props.scope === 'stage')
  )
    return
  const fr = m.frames[idx]
  if (!fr) return
  const time = props.video?.currentTime ?? 0
  const at =
    reduced.value === 'reduce'
      ? idx
      : motionFrameTime(
          props.video,
          idx,
          props.timeline,
          props.fps,
          props.highlight || props.cameraShot?.impact !== undefined
            ? 'shot'
            : props.cameraShot || o.view === 'follow'
              ? 'camera'
              : 'sample',
        )
  const ballAt = (frame: number | undefined) => videoBall(props.nearby ?? props.chunk, frame)
  const seg =
    segments.value?.runId === m.runId && segments.value.sha256 === m.sha256
      ? segments.value.frames[idx]
      : null
  const imageBall = props.showBall === false ? undefined : ballAt(idx)
  if (props.cameraShot && props.video) {
    const pieces = props.nearby ?? props.chunk
    const whole = rallyCrop(
      m,
      sampleShot(props.cameraShot, at),
      goalOf(props.cameraShot),
      pieces,
      props.scope === 'stage' || opts.value.reprise === 'orbit',
    )
    const crop = steadied(whole, m, pieces, idx, at)
    if (reduced.value !== 'reduce') {
      const framing = film(ctx, props.video, w, h, crop.x, crop.y, crop.zoom)
      filmImpact(ctx, framing, m, idx, sampleShot(props.cameraShot, at), seg, imageBall, props.hero)
    }
    return
  }
  const id = selected.value?.id ?? null
  const p = selected.value?.person ?? null
  const tone = props.color ?? '#29b18c'
  // The camera directs itself until somebody turns it by hand.
  const orbit = o.autoOrbit !== false && reduced.value !== 'reduce'
  if (floating.value) {
    const miniCanvas = inset.value,
      context = miniCanvas?.getContext('2d')
    if (miniCanvas && context) {
      const width = Math.round(miniSize.width.value * ratio),
        height = Math.round(miniSize.height.value * ratio)
      if (miniCanvas.width !== width) miniCanvas.width = width
      if (miniCanvas.height !== height) miniCanvas.height = height
      context.clearRect(0, 0, width, height)
      if (width && height)
        insetReady.value = !!drawWide(
          context,
          width,
          height,
          m,
          idx,
          at,
          props.hits,
          props.kits,
          o.angle,
          orbit,
          o.zoom,
          props.showBall !== false,
          props.fps,
        )
    }
  }
  if (!props.highlight && virtualView.value) {
    hall = drawWide(
      ctx,
      w,
      h,
      m,
      idx,
      at,
      props.hits,
      props.kits,
      o.angle,
      orbit,
      o.zoom,
      props.showBall !== false,
      props.fps,
    )
    if (!hall && props.scope !== 'stage')
      info.value = wideRenderer.value ? '這一幀無法顯示 3D 全場，顯示原片' : '3D 載入中'
    return
  }
  if (props.highlight) {
    const edit = sampleShot(props.highlight, at)
    if (renderer.value?.(ctx, w, h, shotOptions(m, edit, idx, at, { seg, imageBall }))) return
    // A slow WebGL import must not force a wide frame mid-approach.
    if (props.video && reduced.value !== 'reduce') {
      const pieces = props.nearby ?? props.chunk
      const whole = rallyCrop(m, edit, goalOf(edit), pieces)
      const crop = steadied(whole, m, pieces, idx, at)
      const framing = film(ctx, props.video, w, h, crop.x, crop.y, crop.zoom)
      filmImpact(ctx, framing, m, idx, edit, seg, imageBall, props.hero)
    }
    return
  }
  const factor = props.scope === 'stage' ? Math.max : Math.min
  let scale = factor(w / m.width, h / m.height),
    dx = (w - m.width * scale) / 2,
    dy = (h - m.height * scale) / 2
  const duration = props.video?.duration
  const finish = Math.min(
    props.clipTo ?? Infinity,
    duration && Number.isFinite(duration) ? duration : Infinity,
  )
  const follow =
    o.view === 'follow'
      ? frameFollow(
          followCrop(m, at, props.hits, props.focus, o.zoom),
          followIn.elapsed(time, props.clipFrom ?? 0, !!props.video?.paused),
          finish - time,
        )
      : null
  const following = follow && props.video && props.video.readyState >= 2
  if (following && follow && props.video) {
    const z = follow.zoom
    const areaW = m.width * scale,
      areaH = m.height * scale
    const x = Math.max(0, Math.min(m.width - m.width / z, follow.x * m.width - m.width / z / 2))
    const y = Math.max(
      0,
      Math.min(m.height - m.height / z, follow.y * m.height - (m.height / z) * 0.5),
    )
    const v = props.video
    ctx.drawImage(
      v,
      (x * v.videoWidth) / m.width,
      (y * v.videoHeight) / m.height,
      v.videoWidth / z,
      v.videoHeight / z,
      dx,
      dy,
      areaW,
      areaH,
    )
    scale *= z
    dx -= x * scale
    dy -= y * scale
  }
  if (!virtualView.value)
    drawAnnotations(ctx, {
      scale,
      dx,
      dy,
      ratio,
      m,
      idx,
      fr,
      p,
      o,
      seg,
      focus: props.focus,
    })
  if (following && props.paintFollow) {
    ctx.save()
    props.paintFollow(
      ctx,
      { x: dx / w, y: dy / h, width: (m.width * scale) / w, height: (m.height * scale) / h },
      idx,
    )
    ctx.restore()
  }
}
const invalidate = useMotionPaint({
  video: () => props.video,
  continuous: () =>
    !!(
      canvas.value &&
      size.width.value &&
      size.height.value &&
      media.value &&
      !props.suspended &&
      reduced.value !== 'reduce' &&
      (props.cameraShot || virtualView.value || floating.value || view.value === 'follow')
    ),
  paint,
})
defineExpose({ refresh: () => invalidate(), hall: () => hall })
watch(
  [
    canvas,
    inset,
    mini.box,
    miniSize.width,
    miniSize.height,
    wideRenderer,
    renderer,
    reduced,
    size.width,
    size.height,
    media,
    segments,
    frameNow,
    () => props.timeline,
    () => props.fps,
    () => props.suspended,
    () => props.clipFrom,
    () => props.clipTo,
    view,
    () => props.chunk,
    () => props.nearby,
    () => props.highlight,
    () => props.cameraShot,
    () => props.focus,
    () => props.hits,
    () => props.route,
    () => props.color,
    () => props.kits,
    () => props.scoreCorner,
    () => props.showBall,
    () => props.paintFollow,
    () => props.wide,
    () => props.video,
    () => JSON.stringify(opts.value),
  ],
  () => {
    if ((props.highlight ?? props.cameraShot)?.impact !== undefined) invalidate.paintNow()
    else invalidate()
  },
  { flush: 'post' },
)
</script>
<template>
  <div
    v-if="enabled"
    ref="host"
    class="motion-layer"
    :data-view="cameraShot ? 'slow' : highlight ? 'replay' : view"
    :data-impact="highlight?.impact"
    :data-ready="!!media"
    :data-twin="shotCheck ?? 'ready'"
    :data-frame="frame"
    :data-renderer="(virtualView || floating) && renderer ? 'mesh' : undefined"
  >
    <!-- A seek within a shot may hold that shot, but never an earlier scene. -->
    <canvas
      :key="[runId, cameraShot || highlight ? 'shot' : view].join('/')"
      ref="canvas"
      aria-hidden="true"
    />
    <MotionHud
      v-if="!highlight && !cameraShot && panels.length"
      :panels="panels"
      :player-side="playerSide"
      :stage="scope === 'stage'"
      :score-corner="scoreCorner"
      :width="size.width.value"
      :map="opts.view === 'video' && replaySettings?.layers.value.map"
      :inset="floating ? mini.box.value : null"
    />
    <div v-if="floating && media" class="inset" :style="mini.style.value" @click.stop>
      <canvas ref="inset" aria-label="同步 3D 球場" />
      <div v-if="!insetReady" class="inset-message">
        {{ wideRenderer ? '這一幀無 3D 畫面' : '3D 載入中' }}
      </div>
      <div
        class="handle"
        title="拖曳小窗，按兩下重設位置"
        @pointerdown="mini.startMove"
        @dblclick="mini.reset"
      >
        <Move :size="15" />
      </div>
      <button class="dismiss" type="button" aria-label="關閉小窗" @click.stop="opts.view = 'video'">
        <X :size="15" />
      </button>
      <div class="resize" title="調整小窗大小" @pointerdown="mini.startResize">
        <MoveDiagonal2 :size="16" />
      </div>
    </div>
    <span v-if="!highlight && !cameraShot && (hint || info)" class="motion-info" data-copy="text">{{
      hint || info
    }}</span>
  </div>
</template>
<style scoped>
.motion-layer,
.motion-layer canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: hidden;
}
.motion-layer {
  container-type: inline-size;
}
.motion-layer > span {
  position: absolute;
  background: rgb(12 16 20 / 86%);
  color: white;
  font-size: clamp(11px, 1.55cqw, 26px);
  line-height: 1.45;
  padding: 0.32em 0.65em;
  border-left: 3px solid #86d9b4;
  max-width: 88%;
  font-variant-numeric: tabular-nums;
}
.motion-info {
  top: 4%;
  left: 3%;
}
.inset-message {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #eee;
  font-size: 13px;
}
.inset {
  z-index: 2;
  background: #0b1c26;
  box-shadow: 0 4px 24px #0008;
  overflow: hidden;
  border-radius: 10px;
  outline: 1px solid #ffffff40;
  pointer-events: auto;
  touch-action: none;
}
.handle,
.resize,
.dismiss {
  position: absolute;
  display: grid;
  place-items: center;
  color: white;
  background: #07152088;
  border: 0;
  touch-action: none;
  user-select: none;
  min-width: 30px;
  min-height: 30px;
}
.handle {
  inset: 0;
  align-items: start;
  justify-items: start;
  padding: 7px;
  cursor: grab;
  background: transparent;
  filter: drop-shadow(0 1px 3px black);
}
.handle:active {
  cursor: grabbing;
}
.resize {
  bottom: 0;
  right: 0;
  cursor: nwse-resize;
  border-radius: 8px 0 0;
}
.dismiss {
  top: 0;
  right: 0;
  cursor: pointer;
  border-radius: 0 0 0 8px;
}
</style>
