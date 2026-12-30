<script setup lang="ts">
import { STAGE_COVERED } from '~/composables/stage/useStagePlaying'
import { useElementSize, useIntervalFn } from '@vueuse/core'
import '@fontsource-variable/noto-sans-tc/wght.css'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import {
  STAGE_CORNER,
  STAGE_COVER,
  STAGE_LEAN,
  DEFAULT_LAYERS,
  isPictureScene,
  NO_TRANSPORT,
  sameScene,
  type StageClipState,
  type StageControl,
  type StageCue,
  type StageLayers,
  type StagePictureMessage,
  type StagePlayer,
  type StageScene,
  type StageTransport,
} from '~/lib/stage/stageLink'
import { BOARD, STAGE_HEIGHT, STAGE_TIMES, STAGE_WIDTH } from '~/lib/stage/stageMotion'
import {
  highlightedRallies,
  REEL_LABELS,
  stageLeaders,
  stageMoments,
  stageReel,
  stageSheets,
  type StageMoment,
} from '~/utils/stage/stageHighlights'
import { createProgramme, isTold } from '~/utils/director/programme'
import { pointHero } from '~/utils/replay/pointPlay'
import { afterFor, rallyAfter, restScene } from '~/utils/stage/stageAfter'
import { STAGE_LEVEL } from '~/utils/stage/stageLevel'
import {
  liveCaptureId,
  playableRallies,
  rallyClipUrl,
  newestRally,
  sidesOf,
  stagePlayer,
  stageScore,
  type StageScore,
} from '~/utils/stage/stagePresentation'
import { routesTitle, sameSubject, subjectOf } from '~/utils/stage/stageSubject'
import type StageCurtain from './StageCurtain.vue'
import type StageStinger from './StageStinger.vue'
import { STAGE_SERVED } from '~/lib/stage/stageLink'
import { servingTeam } from '~/utils/stage/servingTeam'
import type { StingerFace } from './StageStinger.vue'
import type StagePicture from './StagePicture.vue'

/**
 * The big screen. Its rule: nothing goes on air before it can be played, and until then the scene
 * on screen stays. It also decides by itself when a replay starts and ends.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  cue: StageCue
  /** The scene that is likely to be next; its clip is loaded behind the others. */
  prepare?: StageScene | null
  layers?: StageLayers
  /** How much is left out on a busy computer. */
  level?: number
  /** The preview shows a scene without the move that leads to it, and without playing it. */
  still?: boolean
  /** The director's copy of what is on air: it plays no video and decides nothing. */
  mirror?: boolean
  /** Plays its own video, but only the on-air stage chooses the next clip. */
  follower?: boolean
  /** The picture on air, for `mirror` and `still`. */
  picture?: StagePictureMessage | null
  /** For `mirror`: what the big screen measured. */
  delayS?: number | null
  /** For `still`: the big screen is loading the clip already. */
  wait?: boolean
  /**
   * 0 while the match is only the copy from the last visit. When it changes, everything in the match
   * counts as known, see `createCatchUp`.
   */
  catchUp?: number
}>()
const emit = defineEmits<{
  showing: [label: string]
  /** What is on air now. It differs from the cue once a replay has ended: then `done` was played. */
  scene: [value: StageScene, done: StageScene | null]
  /** A scene that cannot go on air, because its clip cannot be read. */
  failed: [value: StageScene]
}>()

const frame = useTemplateRef<HTMLElement>('frame')
const { width, height } = useElementSize(frame)
const scale = computed(
  () => Math.min(width.value / STAGE_WIDTH, height.value / STAGE_HEIGHT) || 0.0001,
)
const layers = computed(() => props.layers ?? DEFAULT_LAYERS)
const stageLayout = provideStageLayout()
const gate = provideStageGate()
provide(
  STAGE_CORNER,
  computed(() => (props.cue.scorebug ? props.cue.corner : 'left')),
)
const level = computed(() => props.level ?? 0)

/* A replay or reel lies over the live picture. The newest is on top; the old one goes once it is
   covered or gone. One that is not on air yet waits here, loaded and invisible. */
type OverlayScene = Extract<StageScene, { kind: 'rally' | 'reel' }>
interface Overlay {
  id: number
  scene: OverlayScene
  /** Stored as a whole before it plays. */
  stored: boolean
  /** Changes when it goes on air. The elements never move: that would stop the video. */
  z: number
}
type Curtain = InstanceType<typeof StageCurtain>
/** What the programme put on air: it always goes back to the score that waits. */
const automatic = reactive(new Set<number>())
/** Others wait behind these, so they are not told again. */
const once = reactive(new Set<number>())
const after = (scene: StageScene) =>
  afterFor(props.cue.playback.after, scene.kind, holdLive.value, props.cue.automatic)
const repeats = (overlay: Overlay) =>
  !props.follower && after(overlay.scene) === 'repeat' && !automatic.has(overlay.id)
const overlays = shallowRef<Overlay[]>([])
const curtains = new Map<number, Curtain>()
const liveCurtain = useTemplateRef<Curtain>('liveCurtain')
const copy = useTemplateRef<InstanceType<typeof StagePicture>>('copy')
const players = new Map<number, StagePlayer & { followPart?: (part: number) => void }>()
const matchPlayer = useTemplateRef<StagePlayer>('matchPlayer')
function keepPlayer(id: number, node: StagePlayer | null) {
  if (node) players.set(id, node)
  else players.delete(id)
}
const onAirPlayer = () =>
  shownId.value !== null
    ? players.get(shownId.value)
    : onAir.value.kind === 'live'
      ? matchPlayer.value
      : null
function control(value: StageControl) {
  if (value.action !== 'again') return onAirPlayer()?.control(value)
  // The same picture once more: it comes on like the first time.
  const start = () => onAirPlayer()?.control({ action: 'restart' })
  if (!stinger.value) return start()
  const scene = onAir.value
  const rally =
    scene.kind === 'rally'
      ? (props.match.rallies.find(item => item.id === scene.rallyId) ?? null)
      : scene.kind === 'live'
        ? matchRally.value
        : null
  void stinger.value.cover(faceOf(scene, rally), start, canPlay)
}
function transport(): StageTransport {
  if (props.follower && shownId.value !== null && !played.has(shownId.value)) return NO_TRANSPORT
  return onAirPlayer()?.transport() ?? NO_TRANSPORT
}
function followPart(part: number) {
  if (!props.follower || shownId.value === null || onAir.value.kind !== 'reel') return
  players.get(shownId.value)?.followPart?.(part)
}
const loads = reactive(new Map<number, { state: StageClipState; progress: number }>())
const played = reactive(new Set<number>())
const FIRST_Z = 2
let lastId = 0
let lastZ = FIRST_Z
let turn = 0

const isOverlay = (scene: StageScene): scene is OverlayScene =>
  !props.mirror && (scene.kind === 'rally' || scene.kind === 'reel')
const opening: StageScene = isOverlay(props.cue.scene) ? { kind: 'live' } : props.cue.scene

/** What the audience reads: it changes when a new picture reaches the score in the corner. */
const front = shallowRef<{ scene: StageScene; id: number | null }>({ scene: opening, id: null })
// A hidden preview or departing curtain must not hide the captions of the picture on air.
const closeUps = reactive(new Set<number>())
const inCloseUp = computed(() => front.value.id !== null && closeUps.has(front.value.id))
function onCloseUp(id: number, visible: boolean) {
  if (visible) closeUps.add(id)
  else closeUps.delete(id)
}
const scene = computed(() => front.value.scene)
/** Where the player stands who the scene is about; they set off as soon as the move begins. */
const place = shallowRef<StageScene>(opening)
/** What is on air: it changes when the move begins. */
const onAir = shallowRef<StageScene>(opening)
/** What was played to its end just before this. */
const done = shallowRef<StageScene | null>(null)
const covered = ref(false)
/** From closed doors until they begin to open. */
const shut = ref(false)
watch(covered, value => (shut.value = value), { flush: 'sync' })
provide(STAGE_COVERED, covered)
const moving = ref(false)
/** The overlay on air. */
const shownId = ref<number | null>(null)
const waits = () => onAir.value.kind === 'auto'
/** Taken, but still loading. */
const wanted = shallowRef<{ scene: OverlayScene; id: number; auto: boolean; at: number } | null>(
  null,
)
const preparedId = ref<number | null>(null)
const lastFailed = ref(false)

const clipOf = (next: StageScene) => {
  const rally = next.kind === 'rally' && props.match.rallies.find(item => item.id === next.rallyId)
  return rally ? rallyClipUrl(rally) : null
}
/**
 * What is chosen before it is taken is stored first. So is a clip that is taken at once, when most
 * of it is needed anyway before it can play: a short one, or one that is partly here. The others
 * start sooner from their address.
 */
const SHORT_CLIP_S = 6
const PARTLY_HERE = 0.25
function storesFirst(next: OverlayScene) {
  if (next.kind !== 'rally') return false
  const rally = props.match.rallies.find(item => item.id === next.rallyId)
  const seconds = Number(rally?.submission.clip?.duration_us ?? 0) / 1_000_000
  return seconds < SHORT_CLIP_S || clipStatus(clipOf(next)).progress > PARTLY_HERE
}
function addOverlay(next: OverlayScene, stored: boolean) {
  const overlay = { id: ++lastId, scene: next, stored, z: FIRST_Z }
  loads.set(overlay.id, { state: 'loading', progress: 0 })
  overlays.value = [...overlays.value, overlay]
  return overlay
}
function dropOverlays(gone: (overlay: Overlay) => boolean) {
  const left = overlays.value.filter(overlay => !gone(overlay))
  if (left.length === overlays.value.length) return
  for (const overlay of overlays.value)
    if (!left.includes(overlay)) {
      loads.delete(overlay.id)
      played.delete(overlay.id)
      automatic.delete(overlay.id)
      once.delete(overlay.id)
      closeUps.delete(overlay.id)
    }
  overlays.value = left
}
const waitingFor = (next: StageScene) =>
  overlays.value.find(overlay => !played.has(overlay.id) && sameScene(overlay.scene, next))

/** Loads the clip of a scene, so that taking it only has to play it. */
function load(next: StageScene | null) {
  lastFailed.value = false
  const known = next && waitingFor(next)
  const overlay = known || (next && isOverlay(next) ? addOverlay(next, true) : null)
  preparedId.value = overlay?.id ?? null
  // One that is coming on air counts as played only once the doors are shut; it must not go either.
  const needed = [overlay?.id, wanted.value?.id, shownId.value]
  dropOverlays(item => !played.has(item.id) && !needed.includes(item.id))
  if (next?.kind !== 'player' || !props.analytics) return
  const id = stagePlayer(props.analytics, next.rosterEntryId, props.match)?.highlight?.rallyId
  const rally = props.match.rallies.find(item => item.id === id)
  const url = rally && rallyClipUrl(rally)
  if (url) prefetchClips([url], 'next')
}

function forgetWanted() {
  const id = wanted.value?.id
  wanted.value = null
  if (id !== preparedId.value) dropOverlays(overlay => overlay.id === id)
}
function show(next: StageScene, auto = false) {
  if (sameScene(next, wanted.value?.scene ?? onAir.value)) return
  lastFailed.value = false
  forgetWanted()
  // Back to what is still on screen: whatever was loading has been called off.
  if (sameScene(next, onAir.value)) return
  if (!isOverlay(next)) {
    void go(next, null)
    return
  }
  const overlay = waitingFor(next) ?? addOverlay(next, !props.still && storesFirst(next))
  if (props.still) {
    void go(next, overlay)
    return
  }
  wanted.value = { scene: next, id: overlay.id, auto, at: Date.now() }
  const url = clipOf(next)
  // One that plays from its address must not be loaded a second time beside it.
  if (url && overlay.stored) prefetchClips([url], 'air')
  settleWanted()
}
/** A clip that does not come in this time is left out. */
const LOAD_MS = 60_000
watch(wanted, (now, _before, clean) => {
  if (!now?.auto) return
  // Also when nothing is heard of its clip any more.
  const timer = setTimeout(() => wanted.value === now && forgetWanted(), LOAD_MS)
  clean(() => clearTimeout(timer))
})
function settleWanted() {
  const now = wanted.value
  if (!now) return
  const state = loads.get(now.id)?.state
  if (state === 'loading' || state === undefined) return
  const late = now.auto && (!waits() || Date.now() - now.at > LOAD_MS)
  const overlay = overlays.value.find(item => item.id === now.id)
  wanted.value = null
  if (state === 'ready' && !late && overlay) {
    if (now.auto) {
      automatic.add(overlay.id)
      if (programme.behind()) once.add(overlay.id)
    }
    void go(now.scene, overlay)
    return
  }
  dropOverlays(item => item.id === now.id)
  // The next rally cannot be shown, and the one on air is over.
  if (shownId.value !== null && shownId.value === over) rest()
  if (state === 'failed' && !now.auto) {
    lastFailed.value = true
    emit('failed', now.scene)
  }
}
function onLoad(id: number, change: { state?: StageClipState; progress?: number }) {
  const load = loads.get(id)
  if (!load) return
  loads.set(id, { ...load, ...change })
  if (wanted.value?.id === id) settleWanted()
}

const stinger = useTemplateRef<InstanceType<typeof StageStinger>>('stinger')
/** What stands on the doors between two pictures: who plays, the score, and what comes. */
function faceOf(next: StageScene, rally: CoachRally | null): StingerFace {
  const [home, away] = props.match.teams
  const value =
    isPictureScene(next) && next.kind !== 'reel' && !(next.kind === 'live' && holdLive.value)
      ? stageScore(props.match, rally, false)
      : null
  const ends = sidesOf(props.match, rally ?? newestRally(props.match)) ?? {
    left: { side: 'home', name: home?.name ?? '' },
    right: { side: 'away', name: away?.name ?? '' },
  }
  const end = (item: { side: 'home' | 'away'; name: string }) => ({
    ...item,
    points: value ? value[item.side].points : null,
  })
  return {
    label: labelOf(next, rally),
    title: titleOf(next),
    left: end(ends.left),
    right: end(ends.right),
  }
}
/** Highlights open with a title of their own: whose they are, or what kind, and how many. */
function titleOf(next: StageScene): StingerFace['title'] {
  if (next.kind !== 'reel' || !props.analytics) return undefined
  const count = stageReel(stageMoments(props.match, props.analytics), next, props.cue.reel).length
  const sub = `${next.setNumber === null ? '全場' : `第 ${next.setNumber} 局`} · ${count} 球`
  const own = next.rosterEntryId ? stagePlayer(props.analytics, next.rosterEntryId) : null
  return own
    ? {
        side: own.teamId === props.match.teams[1]?.id ? 'away' : 'home',
        jersey: own.jersey,
        name: own.name,
        sub: `${REEL_LABELS[next.reel]} · ${count} 球`,
      }
    : { side: null, jersey: null, name: REEL_LABELS[next.reel], sub }
}
const BOARD_NAMES = {
  live: '比賽',
  auto: '目前比分',
  rally: '回放',
  card: '對戰',
  sets: '局數比分',
  teams: '兩隊比較',
  distribution: '舉球分配',
  connections: '接發路徑',
  attackers: '攻擊重心',
  flow: '本局走勢',
  leaders: '得分排行',
  zones: '落點',
  speeds: '最快球速',
} as const
function labelOf(next: StageScene, rally: CoachRally | null) {
  if (next.kind === 'reel') {
    const own =
      props.analytics && next.rosterEntryId && stagePlayer(props.analytics, next.rosterEntryId)
    return own ? `${own.jersey} ${own.name} 精華` : REEL_LABELS[next.reel]
  }
  if (next.kind === 'live' && liveCaptureId(props.match)) return '直播'
  if (rally) return `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球`
  if (next.kind === 'routes') {
    const own =
      props.analytics && next.rosterEntryId && stagePlayer(props.analytics, next.rosterEntryId)
    return own
      ? `${routesTitle(next.show, own.jersey)} · ${own.name}`
      : routesTitle(next.show, null)
  }
  return next.kind === 'player' ? '球員介紹' : BOARD_NAMES[next.kind as keyof typeof BOARD_NAMES]
}
/** The match that is played back asks for the same doors between its rallies. */
provide(STAGE_COVER, (rally, swap, label, begins): Promise<void> => {
  const { kind } = onAir.value
  if ((kind !== 'live' && kind !== 'reel') || !stinger.value) {
    swap()
    return Promise.resolve()
  }
  const face = faceOf({ kind: 'live' }, rally)
  if (begins) face.title = titleOf(onAir.value)
  return stinger.value.cover(label ? { ...face, label } : face, swap, canPlay)
})
/** The doors open on a picture, not on a player that still loads. */
const canPlay = () => (videoOnScreen()?.readyState ?? 4) >= 2
/** The point of the rally that the match shows has been seen. */
const matchDecided = ref(false)
/** Both at once: with the old rally undecided again, its point would be told a second time. */
function onMatchRally(rally: CoachRally | null) {
  if (rally?.id !== matchRally.value?.id) matchDecided.value = false
  matchRally.value = rally
}

/** The doors, and the move from one scene of a player to another. */
let doors: Promise<void> | null = null
let passing: Promise<void> | null = null
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
/** Nobody waits longer than this for the picture of the next scene, or for a move that hangs. */
const PASS_WAIT_MS = 2_000
/**
 * From one scene of a player to another of the same: who it is stays, and only what is below
 * changes. A picture comes up over what is there; a board is put in place behind the picture that
 * then goes. So there is always something to look at. It is never broken off: the next move waits.
 */
async function pass(next: StageScene, overlay: Overlay | null) {
  const from = front.value
  const arrive = () => (front.value = { scene: next, id: overlay?.id ?? null })
  const curtainOf = (id: number | null) => (id === null ? liveCurtain.value : curtains.get(id))
  const fade = async (id: number | null, to: 0 | 1) => {
    await Promise.race([curtainOf(id)?.fade(to), pause(PASS_WAIT_MS)])
    curtainOf(id)?.set(to)
  }
  place.value = next
  if (isPictureScene(next)) {
    if (overlay) raise(overlay)
    await fade(overlay?.id ?? null, 1)
    arrive()
    if (overlay) liveCurtain.value?.set(0)
  } else {
    arrive()
    await nextTick()
    if (isPictureScene(from.scene)) {
      const since = Date.now()
      while (!canPlay() && Date.now() - since < PASS_WAIT_MS) await pause(50)
      await fade(from.id, 0)
      liveCurtain.value?.set(0)
    } else await pause((BOARD.inDelay + BOARD.in) * 1_000)
  }
  dropOverlays(item => played.has(item.id) && item.id !== overlay?.id)
}
/** It lies on top of the others and plays. */
function raise(overlay: Overlay) {
  played.add(overlay.id)
  lastZ += 1
  overlays.value = overlays.value.map(item =>
    item.id === overlay.id ? { ...item, z: lastZ } : item,
  )
}

/**
 * Moves to a scene. Between two boards only the figures change; every picture comes and goes behind
 * the doors. It can be called in the middle of another move: only the newest scene is put in place.
 */
async function go(next: StageScene, overlay: Overlay | null, ended: StageScene | null = null) {
  const mine = ++turn
  over = null
  done.value = ended
  onAir.value = next
  shownId.value = overlay?.id ?? null
  moving.value = true
  const swap = () => {
    if (mine !== turn) return
    front.value = { scene: next, id: overlay?.id ?? null }
    place.value = next
    if (overlay) {
      raise(overlay)
      curtains.get(overlay.id)?.set(1)
    }
    liveCurtain.value?.set(isPictureScene(next) && !overlay && livePicture.value ? 1 : 0)
    dropOverlays(item => played.has(item.id) && item.id !== overlay?.id)
  }
  const rally =
    next.kind === 'rally'
      ? (props.match.rallies.find(item => item.id === next.rallyId) ?? null)
      : next.kind === 'live'
        ? matchRally.value
        : null
  // One move ends before the next begins; of those that were asked for meanwhile the last one counts.
  if (passing) await passing
  if (mine !== turn) return
  const stays = () => !props.still && !document.hidden && sameSubject(front.value.scene, next)
  if (doors && stays()) await doors
  if (mine !== turn) return
  if (stays()) {
    passing = pass(next, overlay)
    await passing
    passing = null
  } else if (!stinger.value || (!isPictureScene(next) && !isPictureScene(front.value.scene))) swap()
  else {
    const move = stinger.value.cover(faceOf(next, rally), swap, canPlay)
    doors = move
    await move
    if (doors === move) doors = null
  }
  if (mine === turn) moving.value = false
}
watch(
  () => props.cue,
  (cue, previous) => {
    // Changing an option must not bring back a replay that has already ended.
    if (cue.sceneId !== previous.sceneId) show(cue.scene)
  },
)
watch(
  () => props.prepare,
  next => load(next ?? null),
)
// A reel is fixed when it is loaded; one that nobody has seen yet follows the new rules.
watch(
  () => JSON.stringify(props.cue.reel),
  () => {
    const old = (item: Overlay) =>
      item.scene.kind === 'reel' && !played.has(item.id) && item.id !== wanted.value?.id
    if (!overlays.value.some(old)) return
    dropOverlays(old)
    load(props.prepare ?? null)
  },
)
onUnmounted(() => (turn += 1))

const live = ref(false)
const delay = ref<number | null>(null)
/** The live picture stays connected behind the other scenes, so going back to it is instant. */
const small = computed(() => Boolean(props.still || props.mirror))
const holdLive = computed(() => !small.value && liveCaptureId(props.match) !== null)
const liveMounted = ref(false)
const lean = inject(STAGE_LEAN, ref(false))
watch(
  () => holdLive.value || (lean.value ? onAir.value.kind === 'live' : isPictureScene(onAir.value)),
  needed => {
    if (needed) liveMounted.value = true
  },
  { immediate: true },
)
/** A scene that lies over the match has come in by then; the match goes on where it was. */
const COVERED_MS = 1_500
let covering: ReturnType<typeof setTimeout> | undefined
watch(
  () => lean.value && !holdLive.value && onAir.value.kind !== 'live' && !moving.value,
  covered => {
    clearTimeout(covering)
    if (covered)
      covering = setTimeout(() => {
        liveMounted.value = false
        livePicture.value = false
      }, COVERED_MS)
  },
)
onBeforeUnmount(() => clearTimeout(covering))
/** The live scene has something to show. Until then the audience sees the two teams. */
const livePicture = ref(small.value)
watch(livePicture, async shown => {
  if (onAir.value.kind !== 'live') return
  await nextTick()
  void liveCurtain.value?.fade(shown ? 1 : 0)
})
/** The scene as it is drawn. */
const look = computed<StageScene>(() =>
  scene.value.kind === 'live' && !livePicture.value ? { kind: 'card' } : scene.value,
)
onMounted(() => {
  const { scene: first } = props.cue
  if (isOverlay(first)) show(first)
  else if (isPictureScene(first) && livePicture.value) liveCurtain.value?.set(1)
  if (props.prepare) load(props.prepare)
})

const reelPosition = ref(0)
watch(
  () => props.cue.start,
  (start, before) => {
    if (!start || start.id === before?.id || small.value) return
    const place = playableRallies(props.match).findIndex(rally => rally.id === start.rallyId)
    if (place >= 0) reelPosition.value = place
  },
)
const matchRally = shallowRef<CoachRally | null>(null)
/** The replays whose point has been decided; in a reel, the point of the clip on screen. */
const decided = reactive(new Set<number>())
const moments = shallowReactive(new Map<number, StageMoment | null>())
function onMoment(id: number, moment: StageMoment | null) {
  decided.delete(id)
  moments.set(id, moment)
}
const isDecided = computed(() =>
  props.mirror
    ? Boolean(props.picture?.decided)
    : front.value.id !== null && decided.has(front.value.id),
)
/** The match that is played back tells the point of a rally before it goes on to the next. */
const isMatchDecided = computed(() =>
  props.mirror ? Boolean(props.picture?.decided) : matchDecided.value,
)
const isLive = computed(() => (small.value ? Boolean(props.picture?.live) : live.value))
const shownRally = computed(() => {
  const current = scene.value
  if (!isPictureScene(current)) return null
  const id =
    current.kind === 'rally'
      ? current.rallyId
      : small.value && !(current.kind === 'reel' && props.still)
        ? props.picture?.rallyId
        : current.kind === 'reel'
          ? moments.get(front.value.id ?? -1)?.rallyId
          : matchRally.value?.id
  return props.match.rallies.find(rally => rally.id === id) ?? null
})
const flowSheet = computed(() => {
  const current = scene.value
  if (current.kind !== 'flow') return null
  const sheets = stageSheets(props.match)
  return sheets.find(sheet => sheet.setNumber === current.setNumber) ?? sheets.at(-1) ?? null
})
const score = computed<StageScore | null>(() => {
  const value = stageScore(
    props.match,
    shownRally.value,
    scene.value.kind === 'live'
      ? isMatchDecided.value
      : (scene.value.kind === 'reel' || scene.value.kind === 'rally') && isDecided.value,
  )
  const end = flowSheet.value?.points.at(-1)
  return value && end
    ? {
        ...value,
        home: { ...value.home, points: end.home },
        away: { ...value.away, points: end.away },
      }
    : value
})
/** Loaded as soon as such a picture is chosen, so that it is there when it goes on air. */
const flies = (value: StageScene | null | undefined) =>
  value?.kind === 'routes' || value?.kind === 'speeds'
const { flights } = useBallFlights(
  () => props.match.id,
  () => props.analytics,
  () => flies(props.cue.scene) || flies(props.prepare),
)
const player = computed(() =>
  scene.value.kind === 'player' && props.analytics
    ? stagePlayer(props.analytics, scene.value.rosterEntryId, props.match)
    : null,
)
/** The player that the scene is about, whatever it shows of them. */
const who = computed(() => {
  const id = subjectOf(place.value)
  const own = id && props.analytics ? stagePlayer(props.analytics, id) : null
  if (!own) return null
  const side = own.teamId === props.match.teams[1]?.id ? 'away' : 'home'
  return {
    player: own,
    side,
    team: props.match.teams[side === 'home' ? 0 : 1]?.name ?? '',
  } as const
})
const playerPoints = computed(() => {
  if (!player.value || !props.analytics) return 0
  const { home, away } = stageLeaders(props.match, props.analytics)
  return [...home, ...away].find(item => item.id === player.value?.id)?.points ?? 0
})
const playerSide = computed(() =>
  player.value?.teamId === props.match.teams[1]?.id ? 'away' : 'home',
)
/** A live score has no rally of its own; it goes on by itself. */
const scoreAbout = computed(() =>
  scene.value.kind === 'live' && isLive.value ? 'live' : (shownRally.value?.id ?? null),
)
const onLivePicture = computed(() => scene.value.kind === 'live' && isLive.value)
/** A live picture is always ahead of the score, so it has none. */
const showsScore = computed(
  () => isPictureScene(look.value) && props.cue.scorebug && !onLivePicture.value,
)
const pointWinner = computed(() => {
  if (props.still) return null
  const kind = scene.value.kind
  const recorded = kind === 'live' && !isLive.value && showsScore.value && isMatchDecided.value
  if (!recorded && !((kind === 'reel' || kind === 'rally') && isDecided.value)) return null
  const team = shownRally.value?.scoring_team_id
  if (!team || !score.value) return null
  return team === score.value.home.team.id
    ? 'home'
    : team === score.value.away.team.id
      ? 'away'
      : null
})
/** Said once, when the point is told; in a reel everybody knows. */
const intoReel = computed(
  () =>
    Boolean(pointWinner.value && scoreAbout.value && props.analytics) &&
    scene.value.kind !== 'reel' &&
    highlightedRallies(stageMoments(props.match, props.analytics!), props.cue.reel).has(
      scoreAbout.value!,
    ),
)
const served = ref(0)
provide(STAGE_SERVED, served)
const serving = computed(() => {
  // Whoever wins the point serves next: the ball goes over while everybody looks at the score.
  if (pointWinner.value) return pointWinner.value
  const team = servingTeam(props.analytics, shownRally.value)
  if (!team || !score.value) return null
  return team === score.value.home.team.id
    ? 'home'
    : team === score.value.away.team.id
      ? 'away'
      : null
})
const caption = computed(() => {
  if (!score.value) return null
  const rally = shownRally.value
  return {
    place: `第 ${score.value.setNumber} 局${rally ? ` 第 ${rally.display_ordinal} 球` : ''}`,
    kind: '回放',
    live: false,
    more: null,
  }
})
/** Which team is on which side of the picture. A live one goes by the last rally of its set. */
const sides = computed(() => {
  if (!isPictureScene(look.value)) return null
  const onLive = isLive.value && scene.value.kind === 'live'
  return sidesOf(props.match, onLive ? newestRally(props.match) : shownRally.value)
})

/** The names of the teams at the foot stand where they stand; everything else keeps clear. */
const scoreboard = useTemplateRef<{ scored: 'home' | 'away' | null }>('scoreboard')
const namesBar = useTemplateRef<{ $el: HTMLElement }>('namesBar')
watch(
  () => [sides.value?.left.name, sides.value?.right.name, namesBar.value, scoreboard.value?.scored],
  async () => {
    await nextTick()
    const plates = [...(namesBar.value?.$el?.children ?? [])] as HTMLElement[]
    for (const [index, id] of ['name-left', 'name-right'].entries()) {
      const plate = plates[index]
      stageLayout.block(
        id,
        plate
          ? {
              x: index ? STAGE_WIDTH - plate.offsetWidth : 0,
              y: STAGE_HEIGHT - plate.offsetHeight,
              width: plate.offsetWidth,
              height: plate.offsetHeight,
            }
          : null,
      )
    }
  },
  { flush: 'post', immediate: true },
)
/** The big screen runs the programme by itself; only it decides what comes. */
const runs = computed(() => props.cue.automatic && !small.value && !props.follower)
const programme = createProgramme({
  free: () => runs.value && !wanted.value && waits(),
  settled: gate.settled,
  play: rallyId => show({ kind: 'rally', rallyId }, true),
})
/** Every rally that was told already, or was there before this screen was. */
const known = new Set<string>()
/** Since when its analysis is here, while nobody knows who won it. */
const since = new Map<string, number>()
const told = computed(() => playableRallies(props.match).filter(rally => isTold(rally, 0)))
const shownLast = ref<string | null>(null)
/** The rally after which the score stands that waits. */
const toldId = computed(() => (runs.value && shownLast.value) || (told.value.at(-1)?.id ?? null))
watch([onAir, wanted, runs], () => void programme.go(), { flush: 'post' })
// Whoever switches it on sees at once what it does: the last rally is told first.
watch(runs, on => {
  if (!on) return programme.clear()
  const [before, last] = told.value.slice(-2)
  shownLast.value = (last ? before : null)?.id ?? null
  const newest = last ?? before
  if (newest) programme.add([newest.id])
})
onUnmounted(programme.clear)
/** Nothing in the match changes while somebody waits for the winner of a rally. */
const LOOK_AGAIN_MS = 5_000
const looks = ref(0)
useIntervalFn(() => (looks.value += 1), LOOK_AGAIN_MS)
watch(
  [() => playableRallies(props.match), () => props.catchUp ?? 0, looks] as const,
  ([rallies, turn], before) => {
    if (small.value || !turn) return
    if (turn !== before[1]) {
      for (const rally of rallies) if (isTold(rally, 0)) known.add(rally.id)
      shownLast.value ??= told.value.at(-1)?.id ?? null
      return
    }
    const now = Date.now()
    const cut = rallies.filter(rally => !known.has(rally.id))
    const fresh = cut.filter(rally => {
      if (rally.submission.analysis?.status === 'completed' && !since.has(rally.id))
        since.set(rally.id, now)
      return isTold(rally, now - (since.get(rally.id) ?? now))
    })
    for (const rally of fresh) known.add(rally.id)
    if (!runs.value) return
    const url = cut[0] && rallyClipUrl(cut[0])
    // Its analysis takes a little longer than the clip, so the clip is here by then.
    if (url) prefetchClips([url], 'soon')
    if (fresh.length) programme.add(fresh.map(rally => rally.id))
  },
  { immediate: true },
)

/** The overlay that has ended but stays until the next rally can play. */
let over: number | null = null
/** By itself the big screen goes back to the live picture, or without one to the score. */
function rest() {
  void go(restScene(holdLive.value, props.cue.automatic), null, onAir.value)
}
/** Never leaves the last picture standing. Something that is still loading goes on air later. */
function ended(id: number) {
  if (props.still || props.follower || shownId.value !== id) return
  if (automatic.has(id)) {
    // Only now: before it was played the score would have told how it ends.
    if (onAir.value.kind === 'rally') shownLast.value = onAir.value.rallyId
    void go({ kind: 'auto' }, null)
    return
  }
  const chosen = after(onAir.value)
  const next = chosen === 'next' && !wanted.value ? rallyAfter(props.match, onAir.value) : null
  if (next) {
    over = id
    show(next)
  } else if (chosen === 'score') void go({ kind: 'sets' }, null, onAir.value)
  else rest()
}
/** The match that is played back is over. When it comes on again, it starts from its first rally. */
async function matchEnded() {
  if (small.value || onAir.value.kind !== 'live') return
  await go({ kind: 'sets' }, null, onAir.value)
  if (onAir.value.kind !== 'live') reelPosition.value = 0
}
// The next rally is here by the time this one ends.
watch(
  [onAir, () => props.cue.playback.after],
  ([scene]) => {
    const next = !small.value && after(scene) === 'next' ? rallyAfter(props.match, scene) : null
    const url = next && clipOf(next)
    if (url) prefetchClips([url], 'soon')
  },
  { immediate: true },
)

const label = computed(() => {
  const current = scene.value
  const rally = shownRally.value?.display_ordinal ?? '—'
  switch (current.kind) {
    case 'player':
      return player.value ? `#${player.value.jersey} ${player.value.name}` : '球員'
    case 'rally':
      return `第 ${rally} 球回放`
    case 'reel':
      return REEL_LABELS[current.reel]
    case 'live':
      if (holdLive.value) return live.value ? '直播' : '正在連接直播'
      return shownRally.value ? `比賽回放 第 ${rally} 球` : '等待比賽畫面'
    default:
      return {
        auto: '自動導播',
        card: '對戰卡',
        sets: '局數比分',
        teams: '兩隊比較',
        distribution: '舉球分配',
        connections: '接發路徑',
        attackers: '攻擊重心',
        flow: '本局走勢',
        leaders: '得分排行',
        zones: '落點',
        routes: '全部球路',
        speeds: '最快球速',
      }[current.kind]
  }
})
watch(label, value => emit('showing', value), { immediate: true })
watch([onAir, done], ([scene, ended]) => emit('scene', scene, ended), { immediate: true })

/** The video the audience sees now, or the one behind the board. */
function videoOnScreen() {
  if (!isPictureScene(look.value)) {
    const own = look.value.kind === 'player' ? '.player-scene video' : '.footage video'
    return frame.value?.querySelector<HTMLVideoElement>(own) ?? null
  }
  const curtain = shownId.value === null ? liveCurtain.value : curtains.get(shownId.value)
  return (
    [...(curtain?.root?.querySelectorAll('video') ?? [])].findLast(
      video => video.readyState >= 2 && video.videoWidth > 0 && !video.closest('.waiting, .hidden'),
    ) ?? null
  )
}
defineExpose({
  control,
  transport,
  followPart,
  videoOnScreen,
  size: () => ({ width: Math.round(width.value), height: Math.round(height.value) }),
  /** Loading of the scene that was taken, or else of the one that is prepared. */
  clip: () => {
    const id = wanted.value?.id ?? preparedId.value
    const load = id !== null && !played.has(id) ? loads.get(id) : undefined
    return {
      state: load?.state ?? (lastFailed.value ? 'failed' : 'none'),
      progress: load?.progress ?? 0,
      waiting: wanted.value !== null,
    } as const
  },
  /** What a copy of the picture needs to show the right score. */
  facts: () => ({
    rallyId: shownRally.value?.id ?? null,
    decided: isDecided.value || (onAir.value.kind === 'live' && matchDecided.value),
    live: isLive.value,
  }),
})
</script>

<template>
  <div ref="frame" class="stage-frame">
    <div
      class="stage stage-type"
      :class="{ still, 'in-close-up': inCloseUp }"
      :style="{
        ...STAGE_TIMES,
        transform: `translate(-50%, -50%) scale(${scale})`,
        ...kitStyle(cue.colors),
      }"
    >
      <StageFootage
        v-if="!isPictureScene(look) || !small"
        :match="match"
        :active="!isPictureScene(look) && look.kind !== 'player' && look.kind !== 'auto'"
        :analytics="analytics"
        :board="look.kind !== 'card'"
        :still="still"
        :mirror="mirror"
        :picture="picture"
        :calm="level >= STAGE_LEVEL.calm"
      />
      <Transition name="board">
        <!-- A board comes on when the doors open; behind them nobody would see it. -->
        <i v-if="shut" key="doors" />
        <StagePlayerBalls
          v-else-if="scene.kind === 'player' && scene.balls && player && analytics"
          :key="`balls:${player.id}`"
          class="player-scene"
          :match="match"
          :analytics="analytics"
          :player="player"
          :balls="scene.balls"
          :side="playerSide"
          :points="playerPoints"
          :layers="layers"
          :colors="cue.colors"
          :level="level"
          :still="still"
          :mirror="mirror"
          :picture="picture"
        />
        <StagePlayer
          v-else-if="scene.kind === 'player' && player && analytics"
          :key="player.id"
          class="player-scene"
          :match="match"
          :analytics="analytics"
          :player="player"
          :side="playerSide"
          :points="playerPoints"
          :still="still"
          :mirror="mirror"
          :picture="picture"
        />
        <StageWaiting
          v-else-if="look.kind === 'auto'"
          key="auto"
          :match="match"
          :shown-id="toldId"
          :live="liveCaptureId(match) !== null"
          :still="still"
        />
        <StageMatchup v-else-if="look.kind === 'card'" key="card" :match="match" :still="still" />
        <StageBoards
          v-else-if="!isPictureScene(look)"
          :key="JSON.stringify(look)"
          :match="match"
          :analytics="analytics"
          :scene="look"
          :colors="cue.colors"
          :flights="flights"
          :still="still"
        />
      </Transition>
      <StageCurtain v-if="liveMounted" ref="liveCurtain" hidden :still="still" class="live-curtain">
        <StagePicture v-if="small" ref="copy" :picture="picture ?? null" />
        <StageLive
          v-else
          ref="matchPlayer"
          v-model:position="reelPosition"
          :match="match"
          :paused="!holdLive && onAir.kind !== 'live' && !moving"
          :on-air="onAir.kind === 'live'"
          :stops="cue.playback.matchEnd === 'stop'"
          :rate="cue.playback.rate"
          :overlay="{ match, analytics, layers, colors: cue.colors, level }"
          @live="live = $event"
          @delay="delay = $event"
          @rally="onMatchRally"
          @decided="matchDecided = true"
          @ended="matchEnded"
          @picture="livePicture = $event"
        />
      </StageCurtain>
      <StageCurtain
        v-for="overlay in overlays"
        :key="overlay.id"
        :ref="
          node => (node ? curtains.set(overlay.id, node as Curtain) : curtains.delete(overlay.id))
        "
        :hidden="!played.has(overlay.id)"
        :still="still"
        :style="{ zIndex: overlay.z }"
      >
        <StageRally
          v-if="overlay.scene.kind === 'rally'"
          :ref="node => keepPlayer(overlay.id, node as StagePlayer | null)"
          :match="match"
          :analytics="analytics"
          :rally-id="overlay.scene.rallyId"
          :allow-highlight="!once.has(overlay.id)"
          :rate="cue.playback.rate"
          :again="repeats(overlay)"
          @restarted="decided.delete(overlay.id)"
          @close-up="onCloseUp(overlay.id, $event)"
          :playing="played.has(overlay.id) && !still"
          :stored="overlay.stored"
          :wait="wait"
          :layers="layers"
          :colors="cue.colors"
          :level="level"
          :still="still"
          @state="onLoad(overlay.id, { state: $event })"
          @progress="onLoad(overlay.id, { progress: $event })"
          @decided="decided.add(overlay.id)"
          @ended="ended(overlay.id)"
        />
        <StageReel
          v-else-if="analytics"
          :follower="follower"
          :ref="node => keepPlayer(overlay.id, node as StagePlayer | null)"
          :match="match"
          :analytics="analytics"
          :scene="overlay.scene"
          :rules="cue.reel"
          :rate="cue.playback.rate"
          :again="repeats(overlay)"
          :playing="played.has(overlay.id) && !still"
          :early="overlay.stored"
          :wait="wait"
          :layers="layers"
          :colors="cue.colors"
          :level="level"
          :still="still"
          @state="onLoad(overlay.id, { state: $event })"
          @progress="onLoad(overlay.id, { progress: $event })"
          @moment="onMoment(overlay.id, $event)"
          @close-up="onCloseUp(overlay.id, $event)"
          @decided="decided.add(overlay.id)"
          @ended="ended(overlay.id)"
        />
      </StageCurtain>
      <StagePointResult
        v-if="pointWinner && score && sides"
        :key="scoreAbout ?? undefined"
        class="above"
        :score="score"
        :winner="pointWinner"
        :left="sides.left.side"
        :hero="pointHero(analytics, shownRally)"
        :kept="intoReel"
      />
      <Transition name="who"
        ><StageWho
          v-if="who"
          :key="who.player.id"
          class="above subject"
          v-bind="who"
          :kind="place.kind"
          :corner="cue.scorebug ? cue.corner : 'left'"
      /></Transition>
      <MatchSideNames
        v-if="sides"
        ref="namesBar"
        class="above names"
        :left="sides.left"
        :right="sides.right"
      />
      <StageTeams
        v-if="score"
        ref="scoreboard"
        :announce-on-name="!!sides"
        class="above scoreboard"
        :score="score"
        :shown="showsScore"
        :serving="serving"
        :served="served"
        :about="scoreAbout"
        :corner="cue.corner"
        :note="caption"
      />
      <StageLiveStatus
        class="above"
        :match="match"
        :shown="onLivePicture && cue.scorebug"
        :delay-s="mirror ? (delayS ?? null) : delay"
        :corner="cue.corner"
      />
      <StageStinger
        ref="stinger"
        @covered="covered = $event"
        @opens="shut = false"
        :still="still"
      />
    </div>
  </div>
</template>

<style>
.stage-type {
  font-family:
    'Archivo Variable', 'Noto Sans TC Variable', 'PingFang TC', 'Microsoft JhengHei', system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
</style>

<style scoped>
.stage-frame {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--ink);
  /* Its own layers are counted in millions; nothing beside it may end up between or below them. */
  isolation: isolate;
}
.live-curtain {
  z-index: 1;
}
.above {
  z-index: 1000000;
}
/* Keep the score legible and all layout reservations stable across a camera move. */
.scoreboard :deep(.bug__score),
.scoreboard :deep(p),
.names,
.subject :deep(b) {
  transition: opacity 280ms ease-in-out;
}
.subject :deep(h1) {
  transition:
    transform var(--focus),
    opacity 280ms ease-in-out;
}
.stage.in-close-up > .scoreboard :deep(.bug__score),
.stage.in-close-up > .scoreboard :deep(p) {
  opacity: 0.94;
}
.stage.in-close-up > .names,
.stage.in-close-up > .subject :deep(h1),
.stage.in-close-up > .subject :deep(b) {
  opacity: 0.78;
}
.stage {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: var(--ink);
  color: var(--chalk);
}
.names {
  --sides: 32px;
}
.board-leave-active {
  transition: opacity var(--board-out);
}
.board-leave-to {
  opacity: 0;
}
.still :deep(*) {
  animation-duration: 1ms !important;
  animation-delay: 0s !important;
  transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .stage :deep(*) {
    animation-duration: 1ms !important;
    animation-delay: 0s !important;
    transition: none !important;
  }
}
</style>
