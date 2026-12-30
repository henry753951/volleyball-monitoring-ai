<script setup lang="ts">
import { shallowReactive } from 'vue'
import { pointFocus, pointHero } from '~/utils/replay/pointPlay'
import { replayTouches } from '~/utils/replay/replayTouches'
import { inkOn } from '~/lib/match/shirtColors'
import {
  contactDetail,
  stableBallSample,
  motionEnabled,
  showsOriginalView,
  type MotionFrame,
} from '~/utils/replay/motionLayers'
import {
  pickRallyHighlight,
  isAttackBlock,
  withHitters,
  type RallyHighlight,
} from '~/utils/replay/rallyHighlight'
import { hallShow } from '~/utils/stage/hallShow'
import { hallSigns } from '~/utils/stage/hallSigns'
import type { StageCloseUp } from '~/utils/stage/stageCloseUp'
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageFocus, StageLayers, TeamColors } from '~/lib/stage/stageLink'
import { drawingWidth } from '~/utils/app/smallScreen'
import { prefersStill, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/media/overlayFrameTimeline'
import {
  boxesAt,
  coverRect,
  drawBox,
  drawFoundCourt,
  drawTrail,
  overlayPlayers,
  projectBoxes,
  steadyBoxes,
  trailAt,
  type StageBox,
} from '~/utils/stage/stageOverlay'
import { STAGE_LEVEL } from '~/utils/stage/stageLevel'
import type { Anchor } from '~/utils/stage/stageLayout'
import {
  callLifetime,
  pendingCalls,
  stageCallLayout,
  playerCredit,
} from '~/utils/stage/stageCallLayout'
import type { BroadcastView } from '~/lib/twin/renderer'
import { useStagePlaying } from '~/composables/stage/useStagePlaying'
import { arcHeat } from '~/utils/replay/hitSpeed'
import { ballRoute } from '~/utils/stage/stageBallRoute'
import { hallPlaces } from '~/utils/stage/hallPlaces'
import { rallyHits } from '~/utils/stage/stageRally'
import { rallyEdition, stageTeams } from '~/utils/stage/stagePresentation'
import { STAGE_CORNER, STAGE_PREVIEW_HIDDEN, STAGE_SERVED } from '~/lib/stage/stageLink'
import type StageCall from './StageCall.vue'
import type StageSpeed from './StageSpeed.vue'

/** The way of the ball and the players, drawn on the frame of the video that is on screen. */
const props = defineProps<{
  rallyId: string
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  video: HTMLVideoElement | null
  layers: StageLayers
  colors: TeamColors
  level: number
  /** The clip itself has loaded: only then may this data use the line. */
  wanted: boolean
  waiting?: boolean
  /** The point is over. */
  over?: boolean
  wide?: boolean
  clipFrom?: number
  clipTo?: number
  /** The picture is about one hit: nobody but its player is marked, and no other hit. */
  only?: StageFocus | null
  /** Nothing is said about the hits. */
  quiet?: boolean
  /** Whom the picture is about stands on it already. */
  titled?: boolean
  /** Preload the motion track only for a single replay or a reel. */
  allowHighlight?: boolean
  highlight?: StageCloseUp | null
  /** This passage is told again in another view. */
  view?: 'figure' | null
}>()
const emit = defineEmits<{
  candidate: [hit: RallyHighlight | null]
  orbitReady: [value: boolean]
}>()

const BIG = new Set(['發球', '殺球', '攔網'])
/** How long a label stays at the place of the hit. */
const LABEL_S = 1.1
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const hidden = inject(STAGE_PREVIEW_HIDDEN, ref(false))
const saver = useDataSaver()
/**
 * By itself only the one who plays the ball is marked, from just before the hit until it has left
 * their hands. Everybody at once is a choice of the director.
 */
const showSpotlight = computed(() => props.layers.on && props.level < STAGE_LEVEL.noBoxes)
const showBoxes = computed(() => showSpotlight.value && props.layers.boxes && !props.only)
const showTrail = computed(
  () =>
    props.layers.on &&
    props.layers.ball &&
    (props.level < STAGE_LEVEL.noTrail || motionActive.value),
)
const showLines = computed(
  () => props.layers.on && props.layers.lines && props.level < STAGE_LEVEL.noTrail,
)
/** On a line that has to be spared, the trail alone is not worth a megabyte. */
const motionSettings = useMotionSettings('stage')
const auto = computed(
  () =>
    props.layers.on &&
    !!props.allowHighlight &&
    motionSettings.value.replays.length > 0 &&
    // An automatic bandwidth dip should neither cancel an active camera move
    // nor suppress a shot already covered by the selected motion layers.
    // Explicitly opting into data saver still disables automatic highlights.
    (!saver.active.value ||
      (saver.mode.value === 'auto' && (motionEnabled(motionSettings.value) || !!props.highlight))),
)
const motionActive = computed(
  () => props.layers.on && (motionEnabled(motionSettings.value) || !!props.view || auto.value),
)
const motionFrame = ref(-1)
/* Read where they are drawn, so that a picture does not render this whole layer again. */
const motionNow = () => motionFrame.value
const ballSample = () => stableBallSample(frames.value, motionFrame.value)
const needsData = computed(
  () =>
    props.wanted &&
    (motionActive.value ||
      showBoxes.value ||
      ((showSpotlight.value || showLines.value || showTrail.value) && !saver.active.value)),
)
/** The model of the court is there for the whole rally, or not at all: that is a switch. */
const showCourt = computed(() => props.layers.on && props.layers.court)
const rally = computed(() => props.match.rallies.find(r => r.id === props.rallyId) ?? null)
const replay = useStageReplay(
  () => (props.wanted && props.layers.on ? props.rallyId : null),
  () => rallyEdition(rally.value),
)
const motionHits = computed(() => replayTouches(replay.value))
const route3d = computed(() => ballRoute(replay.value))
/** The same touches with whoever is seen at the ball; the light and the camera go by these. */
const seenHits = computed(() =>
  withHitters(
    motionHits.value,
    frames.value,
    {
      // Of the film that was analysed; a phone plays a smaller one.
      width: data.manifest.value?.video.width || STAGE_WIDTH,
      height: data.manifest.value?.video.height || STAGE_HEIGHT,
    },
    // Whoever won the point hit it: the hands of a block beside the ball belong to the others.
    touch => (focusHit.value?.({ ...touch, trackId: null }) ? winnerSide.value : touch.side),
  ),
)
/** Only the start of a block, so nothing is worked out again on every frame. */
const block = ref(0)
const runId = computed(() => {
  if (!props.wanted || !props.layers.on) return null
  const known = rally.value?.submission?.analysis
  // An answer from before the analysis was ready knows less than the match does by now.
  return replay.value?.analysis?.id ?? (known?.status === 'completed' ? known.id : null)
})
/** The end of the highlight: its camera is planned as a whole, before it begins. */
const planned = ref<number | null>(null)
const data = useAnalysisFrameChunks(
  () => runId.value,
  block,
  needsData,
  () => planned.value,
)
const frames = shallowRef<MotionFrame[]>([])
watch([runId, motionActive, () => props.wanted], () => {
  frames.value = []
})
const focusHit = computed(() => pointFocus(props.analytics, rally.value))
const hero = computed(() => pointHero(props.analytics, rally.value))
const heroSide = computed(() =>
  rally.value?.scoring_team_id === teams.value?.away.id ? 'away' : 'home',
)
/** How fast the deciding hit was, from the hit on; before it nobody could know. */
const heroKmh = computed(() => {
  const now = props.highlight
  if (!now || !props.layers.speed || now.at < now.script.hit) return null
  const hit = hits.value.find(item => Math.abs(item.at - now.script.hit) < 0.1)
  return hit && now.script.decide <= now.script.hit && readable(hit) ? (hit.kmh ?? null) : null
})
/** The key player on the film itself: who it is has to be seen before the ball is hit. */
const heroMark = computed(() => {
  const color = props.colors[heroSide.value] ?? '#ffffff'
  // Somebody else at the ball than the analysis named: then the light alone, without a name.
  const at = props.highlight?.hitFrame
  const named = motionHits.value.find(item => item.frame === at && !item.landing)?.trackId
  const seen = seenHits.value.find(item => item.frame === at && !item.landing)?.trackId
  const own = named == null || named === seen ? hero.value?.player : null
  return {
    color,
    ink: inkOn(color),
    jersey: own?.jersey || null,
    name: (props.layers.names && own?.name.trim().split(/\s+/).at(-1)) || null,
  }
})
const winnerSide = computed(() => {
  const winner = rally.value?.scoring_team_id
  if (!winner || !replay.value) return null
  return replay.value.rally.left_team.id === winner ? 'left' : 'right'
})
const candidate = computed(() => {
  if (!auto.value || !props.wanted || !data.manifest.value || !frames.value.length) return null
  const fps = data.manifest.value.video.fps
  return pickRallyHighlight(
    seenHits.value,
    frames.value,
    fps.num / fps.den,
    data.manifest.value.frame_timing?.clip_time_us,
    touch =>
      touch.seconds >= (props.clipFrom ?? 0) &&
      touch.seconds <= (props.clipTo ?? Infinity) &&
      // Which touch it was is a matter of the analysis, not of who is seen there.
      motionHits.value.some(item => item.id === touch.id && !!focusHit.value?.(item)),
  )
})
watch(candidate, value => {
  planned.value = value ? frameAt(value.script.dead) : null
  emit('candidate', value)
})
/** The block before stays, so the trail does not break where a new one begins. */
let chunks: AnalysisFrameChunk[] = []
watch(data.currentChunk, chunk => {
  if (chunk && !chunks.includes(chunk)) chunks = [...chunks.slice(-1), chunk]
  draw()
})
const players = computed(() => {
  const all = overlayPlayers(
    replay.value,
    props.match.teams[0]?.id ?? '',
    new Map((props.analytics?.players ?? []).map(item => [item.roster_entry_id, item.team_id])),
  )
  const { only } = props
  if (!only) return all
  // A name may belong only to the hit; then the figure that made the hit gets it.
  return new Map(
    [...all].flatMap(([trackId, player]) =>
      trackId === only.trackId
        ? [[trackId, only.player ? { ...player, ...only.player } : player] as const]
        : only.player && player.id === only.player.id
          ? [[trackId, player] as const]
          : [],
    ),
  )
})
const corner = inject(STAGE_CORNER, ref('left'))
const teams = computed(() => stageTeams(props.match))
const leftIsAway = computed(
  () => replay.value !== null && replay.value.rally.left_team.id === teams.value?.away.id,
)
const kits = computed(() => {
  const own = leftIsAway.value
    ? { left: props.colors.away, right: props.colors.home }
    : { left: props.colors.home, right: props.colors.away }
  const played = props.match.rallies.find(rally => rally.id === replay.value?.rally.id)
  return {
    ...own,
    signs: hallSigns(props.match, played),
    show: hallShow(replay.value, route3d.value, framesPerSecond.value),
  }
})
const hits = computed(() => {
  if (props.quiet) return []
  const all = rallyHits(
    replay.value,
    new Map((props.analytics?.players ?? []).map(item => [item.roster_entry_id, item.team_id])),
  )
  const { only } = props
  if (!only) return all
  return all.filter((hit, index) => {
    if (Math.abs(hit.at - only.at) < 0.1 || (hit.playerId && hit.playerId === only.player?.id))
      return true
    const attack = all[index - 1]
    return (
      hit.label === '攔網' &&
      attack?.label === '殺球' &&
      Math.abs(attack.at - only.at) < 0.1 &&
      isAttackBlock(
        { ...attack, side: attack.teamId },
        { ...hit, side: hit.teamId },
        hit.at - attack.at,
      )
    )
  })
})
/** The number of touches so far. */
const count = ref(0)
const current = computed(() => hits.value[count.value - 1] ?? null)
const served = inject(STAGE_SERVED, null)
watch(
  () => current.value?.id,
  () => {
    const hit = current.value
    // Only as it is struck; after a jump into the rally nothing is told again.
    if (served && !props.waiting && hit?.label === '發球' && clock.at - hit.at < 0.4) served.value++
  },
)
const hitSide = (hit: (typeof hits.value)[number]) =>
  hit.teamId ? (hit.teamId === teams.value?.home.id ? 'home' : 'away') : null
const pixels = computed(() => {
  const width = Math.min(drawingWidth(), props.level >= STAGE_LEVEL.smallCanvas ? 1280 : Infinity)
  return { width, height: (width * STAGE_HEIGHT) / STAGE_WIDTH }
})

let sourceBoxes = new Map<number, StageBox>()
let boxes = new Map<number, StageBox>()
watch(runId, () => {
  sourceBoxes.clear()
  lastFrame = -1
  chunks = []
})
const unit = { x: 0, y: 0, width: 1, height: 1 }
const miniReady = ref(false)
const motion = useTemplateRef<{ refresh?: () => void; hall?: () => BroadcastView | null }>('motion')
let lastFrame = -1
let drawn = false
const framesPerSecond = computed(() => {
  const rate = data.manifest.value?.video.fps
  return rate ? rate.num / rate.den : 60
})
/** The frames of the hits: the way of the ball after each takes its colour. */
const flownFrom = computed(() =>
  (route3d.value?.stops ?? []).map(stop => ({ at: frameAt(stop.at), hit: stop.hit })),
)
/** The strip and the court read this directly without making the stage render on each frame. */
const clock = shallowReactive({ at: 0, duration: 0 })

function frameAt(seconds: number) {
  const timing = data.manifest.value?.frame_timing
  const video = data.manifest.value?.video
  // A seek to duration still displays the last sample. Its end PTS is exclusive.
  if (video && props.video && props.video.duration > 0 && seconds >= props.video.duration)
    return (timing?.clip_time_us.length ?? Number(video.total_frames)) - 1
  const us = String(Math.round(seconds * 1_000_000))
  if (timing) return resolveFrameFromTimeline(us, timing.clip_time_us, timing.clip_end_time_us)
  return video ? resolveFrameFromRate(us, video.fps, video.total_frames) : -1
}

const CALL_WITHIN_S = 0.35
const BEFORE_S = 0.4
const AFTER_S = 0.75
const FADE_S = 0.2
/** How clearly somebody is marked, by the time since they hit the ball. */
function spotlight(since: number) {
  if (since < -BEFORE_S || since > AFTER_S) return 0
  return Math.min(1, (since + BEFORE_S) / FADE_S, (AFTER_S - since) / FADE_S)
}
const CALL_MS = 1350
const CALL_WITH_SPEED_MS = 1600
const TOUCH_MS = 950
const AHEAD_FRAMES = 40
function picture() {
  const { video } = props
  return coverRect(video?.videoWidth ?? 0, video?.videoHeight ?? 0)
}
const SPEED_MS = 3_200
const SPEED_ARC_S = 1.6
/** A tip, or a ball that met the block at once: the figure would only look like a mistake. */
const SLOWEST_ATTACK_KMH = 45
const readable = (hit: { label: string; kmh?: number | null }) =>
  hit.kmh != null && (hit.label !== '殺球' || hit.kmh >= SLOWEST_ATTACK_KMH)
type Call = InstanceType<typeof StageCall>['$props'] & { id: number }
type Speed = InstanceType<typeof StageSpeed>['$props'] & { id: number }
const calls = shallowRef<Call[]>([])
// Only the second pass owns a shot. During the first pass the compositor
// paints source-space graphics through the exact camera used for the film.
const wide = computed(() => !!props.wide)
const firstView = computed(() => (wide.value ? 'video' : (props.view ?? motionSettings.value.view)))
const ready = computed(() => motionActive.value && !!frames.value[motionFrame.value])
const following = computed(() => firstView.value === 'follow' && ready.value && !props.highlight)
const virtual = computed(
  () => !following.value && !showsOriginalView(firstView.value, ready.value, false),
)
const showCalls = useStagePlaying(() => !props.highlight && props.layers.on && !props.waiting)
const showMini = computed(() => showCourt.value && !(ready.value && firstView.value === 'window'))
type Hit = (typeof hits.value)[number]
type Point = { x: number; y: number }
/** The picture that the words lie on, the film or the virtual hall. */
type Sight = { spotOf: (hit: Hit) => Point | null; path: Point[]; players: Iterable<StageBox> }
// Speed follows the picture. Applying a layer during a pause, seeking past
// contact or receiving analysis late must all give the same reading.
const serveIndex = computed(() => {
  if (!showCalls.value || !props.layers.speed || hidden.value || props.wide) return -1
  const t = clock.at
  return hits.value.findLastIndex(
    hit =>
      hit.label === '發球' &&
      hit.kmh != null &&
      t >= (hit.inFlight ? (hit.samples[0]?.[0] ?? hit.at) : hit.at) &&
      t - hit.at < SPEED_MS / 1000,
  )
})
const speed = computed<Speed | null>(() => {
  const index = serveIndex.value
  const hit = hits.value[index]
  if (!hit?.kmh) return null
  return {
    what: hit.inFlight ? '發球・飛行中' : hit.label,
    id: index + 1,
    kmh: hit.kmh,
    who: props.layers.names ? playerCredit(hit.name, hit.jersey) : null,
    side: hitSide(hit),
    right:
      hit.ball && !virtual.value
        ? hit.ball.x > 0.5
        : hit.teamId === replay.value?.rally.right_team.id,
  }
})
/** The stretch that was measured. It goes with the film, not with a word that may leave early. */
const speedArc = computed(() => {
  if (!props.layers.speed || props.waiting) return
  const t = clock.at
  const hit = hits.value.findLast(item => item.at <= t + 0.001)
  return hit && t - hit.at < SPEED_ARC_S && readable(hit) ? hit.samples : undefined
})
useStageGate().busy(() => calls.value.length > 0 && showCalls.value)
let called = 0
const timers = new Set<ReturnType<typeof setTimeout>>()
const stage = useStageLayout()
// A caption still occupies its space until Vue has finished its exit wipe.
const leaving = new Map<number, NonNullable<Call['place']>>()
const callAreas = (except?: Call) => [
  ...leaving.values(),
  ...calls.value.flatMap(call => (call !== except && call.place ? [call.place] : [])),
]
function releaseCall(el: Element) {
  leaving.delete(Number(el.getAttribute('data-call')))
}
function resetCalls() {
  leaving.clear()
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
  if (calls.value.length) calls.value = []
}
function dismiss(entry: Call) {
  if (!calls.value.includes(entry)) return
  if (entry.place) leaving.set(entry.id, entry.place)
  calls.value = calls.value.filter(item => item !== entry)
}
function announce(
  hit: Hit,
  id: number,
  at: Point,
  { spotOf, path: flight, players: near }: Sight,
  existing?: Call,
) {
  const side = hitSide(hit)
  const who = props.layers.names ? playerCredit(hit.name, hit.jersey, false) : null
  const serve = hit.label === '發球'
  const accent = BIG.has(hit.label)
  const kmh = props.layers.speed && accent && readable(hit) ? hit.kmh : null
  const path = [...flight]
  const other =
    hit.label === '殺球' ? hits.value[id] : hit.label === '攔網' ? hits.value[id - 2] : null
  const attack = hit.label === '殺球' ? hit : other
  const block = hit.label === '攔網' ? hit : other
  const paired =
    attack?.label === '殺球' &&
    block?.label === '攔網' &&
    isAttackBlock(
      { ...attack, side: attack.teamId },
      { ...block, side: block.teamId },
      block.at - attack.at,
    )
  const across = paired && other ? spotOf(other) : null
  const divider = across ? (at.x + across.x) / 2 : at.x
  const wing = paired
    ? side
      ? (side === 'away') === leftIsAway.value
        ? 'left'
        : 'right'
      : at.x < divider
        ? 'left'
        : 'right'
    : null
  const crowded = [hits.value[id - 2], hits.value[id]].some(
    next => next && Math.abs(next.at - hit.at) < 0.85,
  )
  const detail =
    hit.trackId == null || accent
      ? hit.label
      : (contactDetail(
          frames.value,
          frameAt(hit.at),
          hit.trackId,
          motionSettings.value,
          hit.label,
          false,
        ) ?? hit.label)
  for (const next of hits.value.slice(id, id + 2)) {
    const spot = next.at - hit.at < 1 ? spotOf(next) : null
    if (spot) path.push(spot)
  }
  const what = crowded || detail.length > 9 ? hit.label : detail
  const decisive =
    hit.label === '殺球' &&
    motionHits.value.some(touch => touch.id === hit.id && focusHit.value?.(touch))
  const featured = paired || decisive
  const hard = accent && !serve
  const layout =
    kmh && serve
      ? { place: null, who: null }
      : stageCallLayout({
          at,
          who,
          number: props.layers.names ? hit.jersey : null,
          kmh,
          wing,
          path,
          compact: crowded || !accent,
          emphasis: featured ? 'featured' : accent ? 'strong' : 'normal',
          divider,
          letters: what.length,
          players: [...near],
          blocked: [...stage.taken(), ...callAreas(existing)],
        })
  if (existing) {
    Object.assign(existing, { who: null, kmh: null, stacked: false }, layout)
    return
  }
  // Rate changes or two events decoded together can beat the planned exit.
  // Keep the latest pair and let the oldest finish its short exit wipe.
  const oldest = calls.value[0]
  if (oldest && calls.value.length >= 2) dismiss(oldest)
  const entry: Call = { id, what, side, at, hard, featured, ...layout }
  calls.value = [...calls.value, entry]
  const timer = setTimeout(
    () => {
      dismiss(entry)
      timers.delete(timer)
    },
    callLifetime(
      kmh && !serve ? CALL_WITH_SPEED_MS : accent ? CALL_MS : TOUCH_MS,
      clock.at,
      hits.value[id + 1]?.at,
      props.video?.playbackRate ?? 1,
    ),
  )
  timers.add(timer)
}
// When a manual apply changes the contents, place the active calls again
// with their new dimensions. Do not trigger a new impact or restart their timers.
watch([() => props.layers.names, () => props.layers.speed], () => {
  for (const call of calls.value) {
    const hit = hits.value[call.id - 1]
    if (hit) announce(hit, call.id, call.at, sight(frameAt(clock.at)), call)
  }
  calls.value = [...calls.value]
})
onBeforeUnmount(resetCalls)
watch(
  showCalls,
  visible => {
    if (!visible) resetCalls()
    else draw()
  },
  { flush: 'post' },
)
function clear(context: CanvasRenderingContext2D) {
  if (!drawn) return
  drawn = false
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, context.canvas.width, context.canvas.height)
}
function draw() {
  // Keep the hit and its camera data available to the local player. A hidden
  // monitor does not need any canvas work, labels or a second miniature court.
  clock.duration = props.video?.duration || 0
  const size = data.manifest.value?.chunk_frame_count
  const seconds = props.waiting ? (props.clipFrom ?? clock.at) : clock.at
  const frame = size ? frameAt(seconds) : -1
  if (size && frame >= 0 && props.layers.on) block.value = Math.floor(frame / size) * size
  if (hidden.value) return
  const touches = hits.value.filter(hit => hit.at <= clock.at + 0.001).length
  if (touches < count.value) {
    // Moved back: the hits are called again.
    called = 0
    resetCalls()
  }
  if (touches !== count.value) count.value = touches
  const context = canvas.value?.getContext('2d')
  const { video } = props
  if (!context) return
  if (motionActive.value) motionFrame.value = frame
  // Switched off, the last drawing fades out.
  if (!props.layers.on) return
  if (!video) return clear(context)
  clear(context)
  if (props.highlight || props.wide) {
    called = count.value
    resetCalls()
    return
  }
  if (virtual.value) {
    announceDue(frame)
    return
  }
  // Contact positions come with the replay even when saving data skips frame chunks.
  if (!size || frame < 0) {
    boxes.clear()
    announceDue(-1)
    return
  }
  if (following.value && video.readyState >= 2) {
    motion.value?.refresh?.()
    return
  }
  drawn = true
  paintSource(context, picture(), frame)
}

function paintFollow(
  context: CanvasRenderingContext2D,
  image: ReturnType<typeof picture>,
  frame: number,
) {
  if (!following.value || hidden.value || frame < 0) return
  paintSource(
    context,
    {
      x: image.x * STAGE_WIDTH,
      y: image.y * STAGE_HEIGHT,
      width: image.width * STAGE_WIDTH,
      height: image.height * STAGE_HEIGHT,
    },
    frame,
  )
}

function paintSource(
  context: CanvasRenderingContext2D,
  rect: ReturnType<typeof picture>,
  frame: number,
) {
  const { width, height } = context.canvas
  context.setTransform(width / STAGE_WIDTH, 0, 0, height / STAGE_HEIGHT, 0, 0)
  if (showLines.value)
    drawFoundCourt(
      context,
      chunks,
      frame,
      rect,
      leftIsAway.value
        ? { left: props.colors.away, right: props.colors.home }
        : { left: props.colors.home, right: props.colors.away },
      true,
    )
  if (showSpotlight.value) {
    const chunk = chunks.find(
      item =>
        frame >= Number(item.startFrameIndex) &&
        frame < Number(item.startFrameIndex) + item.frameCount,
    )
    const jumped = Math.abs(frame - lastFrame) > 6
    const measured = (chunk ? boxesAt(chunk, frame, unit) : []).filter(box =>
      players.value.has(box.trackId),
    )
    if (frame !== lastFrame || !sourceBoxes.size)
      sourceBoxes = steadyBoxes(jumped ? new Map() : sourceBoxes, measured)
    boxes = projectBoxes(sourceBoxes, rect)
    // Farther players first, so nearer ones lie over them.
    if (showBoxes.value)
      for (const box of [...boxes.values()].toSorted((a, b) => a.y + a.height - b.y - b.height)) {
        context.globalAlpha = 0.7
        drawBox(context, box, props.colors[players.value.get(box.trackId)!.side])
      }
    // A hit that comes is known already, so the light is there when the hand meets the ball.
    if (showCalls.value)
      for (const hit of hits.value) {
        const strength = spotlight(clock.at - hit.at)
        const box = strength > 0 && hit.trackId !== null ? boxes.get(hit.trackId) : undefined
        const player = box && players.value.get(box.trackId)
        if (!box || !player) continue
        context.globalAlpha = strength
        drawBox(context, box, props.colors[player.side])
      }
    context.globalAlpha = 1
  }
  if (showTrail.value) {
    drawTrail(context, trailAt(chunks, frame, rect), frame, flownFrom.value, {
      fps: framesPerSecond.value,
      heat: arcHeat(speedArc.value, clock.at),
    })
  }
  announceDue(frame, rect)
  lastFrame = frame
}

function sight(frame: number, rect = picture()): Sight {
  if (virtual.value) {
    const view = motion.value?.hall?.()
    const hall = view && hallPlaces(view, frames.value[frame])
    return {
      spotOf: hit => hall?.spotOf(frames.value[frameAt(hit.at)], hit.trackId) ?? null,
      path: [],
      players: hall?.boxes ?? [],
    }
  }
  const available = frame < 0 ? [] : (data.nearby?.value ?? chunks)
  return {
    spotOf(hit) {
      if (hit.ball)
        return { x: rect.x + hit.ball.x * rect.width, y: rect.y + hit.ball.y * rect.height }
      const point = trailAt(chunks, frameAt(hit.at), rect).at(-1)?.at(-1)
      if (point && Math.abs(point.frame - frameAt(hit.at)) <= 2) return point
      const player = hit.trackId == null ? null : boxes.get(hit.trackId)
      return player ? { x: player.x + player.width / 2, y: player.y } : null
    },
    path: trailAt(available, frame + AHEAD_FRAMES, rect).flat(),
    // Room for the player's jump as well.
    players: [
      ...boxes.values(),
      ...available.flatMap(chunk => [...boxesAt(chunk, frame + 12, rect)]),
    ],
  }
}

function announceDue(frame: number, rect = picture()) {
  if (showCalls.value && !props.over) {
    const due = pendingCalls(hits.value, called, count.value, clock.at)
    const seen = due.length ? sight(frame, rect) : null
    for (const item of due) {
      const spot = seen?.spotOf(item.hit)
      if (!spot) continue
      called = item.id
      announce(item.hit, item.id, spot, seen!)
    }
    if (current.value && clock.at - current.value.at >= CALL_WITHIN_S) called = count.value
  }
}

/* The time of the frame that is shown, not the clock of the player: a box must not trail behind. */
let stop: (() => void) | null = null
function follow(video: HTMLVideoElement | null) {
  stop?.()
  stop = null
  if (!video) return
  let id = 0
  let skipNext = false
  let pending = false
  const refresh = () => {
    skipNext = pending = false
    draw()
  }
  const seeked = () => {
    resetCalls()
    called = 0
    clock.at = video.currentTime
    refresh()
  }
  const paused = () => {
    // The skipped presentation may be the last notification this video sends.
    if (pending && !video.seeking) refresh()
  }
  video.addEventListener('seeked', seeked)
  video.addEventListener('pause', paused)
  const decoded = typeof video.requestVideoFrameCallback === 'function'
  stop = () => {
    video.removeEventListener('seeked', seeked)
    video.removeEventListener('pause', paused)
    if (decoded) video.cancelVideoFrameCallback(id)
    else cancelAnimationFrame(id)
  }
  const shown = (seconds: number) => {
    clock.at = seconds
    const thin =
      !video.paused && !video.seeking && !props.highlight && props.level >= STAGE_LEVEL.halfRate
    pending = thin && skipNext
    skipNext = thin && !skipNext
    if (!pending) draw()
  }
  if (decoded) {
    const next = (_now: number, meta: VideoFrameCallbackMetadata) => {
      shown(meta.mediaTime)
      id = video.requestVideoFrameCallback(next)
    }
    id = video.requestVideoFrameCallback(next)
    return
  }
  const next = () => {
    if (video.currentTime !== clock.at) shown(video.currentTime)
    id = requestAnimationFrame(next)
  }
  next()
}
watch(() => props.video, follow, { immediate: true, flush: 'post' })
watch(hidden, value => {
  if (value) {
    resetCalls()
    return
  }
  // The browser may throttle presentation callbacks for a covered video.
  const video = props.video
  if (video && !video.seeking && !video.ended) clock.at = video.currentTime
  draw()
})
// A switch has to work at once, also on a picture that stands still.
watch(
  [
    motionActive,
    firstView,
    ready,
    () => !!props.highlight,
    () => props.waiting,
    () => props.clipFrom,
    () => props.wide,
    data.manifest,
    showBoxes,
    showTrail,
    showLines,
    () => props.layers.names,
    () => props.colors,
    players,
    pixels,
    hits,
  ],
  () => draw(),
  { flush: 'post' },
)
onBeforeUnmount(() => stop?.())
/* The corner across from the score; where that is full, the layout finds the next one. */
const away = computed(() => (corner.value === 'right' ? 'left' : 'right'))
const courtPlaces = computed<Anchor[]>(() => {
  const { courtPlace } = props.layers
  return [`${courtPlace}-${away.value}`, `${courtPlace === 'top' ? 'bottom' : 'top'}-${away.value}`]
})
const speedPlaces = computed<Anchor[]>(() => {
  const side = speed.value?.right ? 'right' : 'left'
  const { speedPlace } = props.layers
  return [`${speedPlace}-${side}`, `${speedPlace === 'bottom' ? 'middle' : 'bottom'}-${side}`]
})
const animated = computed(() => !import.meta.client || !prefersStill())
</script>

<template>
  <canvas
    ref="canvas"
    class="overlay"
    :data-stage-highlight="!!highlight || undefined"
    :class="{ off: !layers.on, animated }"
    :width="pixels.width"
    :height="pixels.height"
    aria-hidden="true"
  />
  <MotionLayer
    v-if="motionActive && wanted"
    ref="motion"
    scope="stage"
    :paint-follow="paintFollow"
    :prepare-impact="candidate?.trackId != null && !hidden && !waiting"
    :ball-on-court="showMini && miniReady"
    :announcing="!!(calls.length && showCalls)"
    :run-id="runId"
    :video="video"
    :frame="motionNow"
    :suspended="hidden"
    :wide="wide"
    :view="view"
    :clip-from="clipFrom"
    :clip-to="clipTo"
    :fps="
      data.manifest.value
        ? data.manifest.value.video.fps.num / data.manifest.value.video.fps.den
        : undefined
    "
    :timeline="data.manifest.value?.frame_timing?.clip_time_us"
    :hits="seenHits"
    :route="route3d"
    :score-corner="corner === 'right' ? 'right' : 'left'"
    :kits="kits"
    :focus="only?.trackId"
    :hero="heroMark"
    :show-ball="layers.ball"
    :chunk="data.currentChunk.value"
    :nearby="data.nearby?.value"
    :highlight="auto && !highlight?.slow ? (highlight ?? null) : null"
    :upcoming="motionSettings.replays.includes('orbit') ? candidate : null"
    :camera-shot="auto && highlight?.slow ? highlight : null"
    @orbit-ready="emit('orbitReady', $event)"
    @ready="frames = $event"
  />
  <template v-if="!hidden">
    <Transition name="model">
      <StageTouchStrip
        v-if="showCalls && !quiet && !only && !over && clipFrom == null && clipTo == null"
        :clock="clock"
        :hits="motionHits"
      />
    </Transition>
    <Transition name="call">
      <StagePlace
        v-if="highlight && hero?.action && teams && (!titled || heroKmh) && !over"
        :places="['bottom-left', 'middle-left']"
        :order="1"
      >
        <ReplayHighlightPlate
          :hero="hero"
          :side="heroSide"
          :team="teams[heroSide].name"
          :known="titled"
          :kmh="heroKmh"
        />
      </StagePlace>
    </Transition>
    <TransitionGroup name="call" @after-leave="releaseCall">
      <StageCall
        v-for="call in showCalls ? calls : []"
        v-bind="call"
        :kmh="layers.speed ? call.kmh : null"
        :who="layers.names ? call.who : null"
        :key="call.id"
        :data-call="call.id"
      />
    </TransitionGroup>
    <Transition name="call"
      ><StagePlace
        v-if="speed && layers.speed && showCalls"
        :key="speed.id"
        :places="speedPlaces"
        :order="4"
        :smallest="0.52"
        ><StageSpeed v-bind="speed" :who="layers.names ? speed.who : null" /></StagePlace
    ></Transition>
    <Transition name="model"
      ><StagePlace v-if="showMini && replay" :places="courtPlaces" :order="3" :smallest="0.52"
        ><StageMiniCourt
          :replay="replay"
          :highlight="highlight"
          :sample="ballSample"
          :speed-arc="speedArc"
          :over="over"
          :turning="layers.courtTurn"
          :settings="motionSettings"
          :show-ball="layers.ball"
          :corner="away"
          :edge="layers.courtPlace"
          @ready="miniReady = $event"
          :clock="clock"
          :colors="colors"
          :turned="leftIsAway"
          :class="layers.courtSize" /></StagePlace
    ></Transition>
  </template>
</template>

<style scoped>
.overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.overlay.animated {
  transition: opacity var(--layer);
}
/* StagePlace owns the transform. Its initial measured position may be a full
   screen from (0, 0), which must never become a transition's starting point. */
.model-enter-active,
.model-leave-active,
.call-enter-active,
.call-leave-active {
  transition: opacity var(--layer);
}
.model-enter-from,
.model-leave-to,
.call-enter-from,
.call-leave-to {
  opacity: 0;
}
.overlay.off {
  opacity: 0;
}
</style>
