<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import '@fontsource-variable/noto-sans-tc/wght.css'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import {
  STAGE_CORNER,
  DEFAULT_LAYERS,
  isPictureScene,
  sameScene,
  type StageClipState,
  type StageCue,
  type StageLayers,
  type StagePictureMessage,
  type StageScene,
} from '~/lib/stageLink'
import { STAGE_HEIGHT, STAGE_TIMES, STAGE_WIDTH } from '~/lib/stageMotion'
import { REEL_LABELS, stageLeaders, stageSheets, type StageMoment } from '~/utils/stageHighlights'
import { scoreProgressText } from '~/utils/scoreProgress'
import { STAGE_LEVEL } from '~/utils/stageLevel'
import {
  liveCaptureId,
  playableRallies,
  rallyClipUrl,
  stagePlayer,
  stageScore,
  type StagePlayerCard,
  type StageScore,
} from '~/utils/stagePresentation'
import type StageBackdrop from './StageBackdrop.vue'
import type StageCurtain from './StageCurtain.vue'
import type StagePicture from './StagePicture.vue'
import type { TeamsPose } from './StageTeams.vue'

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
  /** What is on air now. It differs from the cue once a replay has ended. */
  scene: [value: StageScene]
  /** A scene that cannot go on air, because its clip cannot be read. */
  failed: [value: StageScene]
}>()

const frame = useTemplateRef<HTMLElement>('frame')
const { width, height } = useElementSize(frame)
const scale = computed(
  () => Math.min(width.value / STAGE_WIDTH, height.value / STAGE_HEIGHT) || 0.0001,
)
const layers = computed(() => props.layers ?? DEFAULT_LAYERS)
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
/** The replays that came on air by themselves: they always go back to the match. */
const automatic = reactive(new Set<number>())
const repeats = (overlay: Overlay) =>
  props.cue.playback.after === 'repeat' && !automatic.has(overlay.id)
const overlays = shallowRef<Overlay[]>([])
const curtains = new Map<number, Curtain>()
const liveCurtain = useTemplateRef<Curtain>('liveCurtain')
const backdrop = useTemplateRef<InstanceType<typeof StageBackdrop>>('backdrop')
const copy = useTemplateRef<InstanceType<typeof StagePicture>>('copy')
const loads = reactive(new Map<number, { state: StageClipState; progress: number }>())
const played = reactive(new Set<number>())
const FIRST_Z = 2
let lastId = 0
let lastZ = FIRST_Z
let turn = 0

const isOverlay = (scene: StageScene): scene is OverlayScene =>
  !props.mirror && (scene.kind === 'rally' || scene.kind === 'reel')
const opening: StageScene =
  !props.still && isOverlay(props.cue.scene) ? { kind: 'live' } : props.cue.scene

/** What the audience reads: it changes when a new picture reaches the score in the corner. */
const front = shallowRef<{ scene: StageScene; id: number | null }>({ scene: opening, id: null })
const scene = computed(() => front.value.scene)
/** What is on air: it changes when the move begins. */
const onAir = shallowRef<StageScene>(opening)
const moving = ref(false)
/** The overlay on air. */
const shownId = ref<number | null>(null)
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
  dropOverlays(
    item => !played.has(item.id) && item.id !== overlay?.id && item.id !== wanted.value?.id,
  )
  if (next?.kind !== 'player' || !props.analytics) return
  const id = stagePlayer(props.analytics, next.rosterEntryId)?.highlight?.rallyId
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
/** An automatic replay that comes too late would show an old point. */
const AUTO_WITHIN_MS = 40_000
function settleWanted() {
  const now = wanted.value
  if (!now) return
  const state = loads.get(now.id)?.state
  if (state === 'loading' || state === undefined) return
  const late = now.auto && (onAir.value.kind !== 'live' || Date.now() - now.at > AUTO_WITHIN_MS)
  const overlay = overlays.value.find(item => item.id === now.id)
  wanted.value = null
  if (state === 'ready' && !late && overlay) {
    if (now.auto) automatic.add(overlay.id)
    void go(now.scene, overlay)
    return
  }
  dropOverlays(item => item.id === now.id)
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

/** For `mirror`: the picture that goes, under the line that takes it away. */
const leaving = useTemplateRef<Curtain>('leaving')
const leavingPicture = useTemplateRef<HTMLCanvasElement>('leavingPicture')
/** Until the first copy of the new picture has come from the big screen. */
const COPY_LAG_MS = 220
/** Where the line is past the score in the corner. */
const cornerX = computed(() => (props.cue.corner === 'right' ? 1_872 : 460))
const playedCurtains = () =>
  overlays.value.flatMap(overlay => {
    const curtain = played.has(overlay.id) ? curtains.get(overlay.id) : undefined
    return curtain ? [curtain] : []
  })

/**
 * Moves to a scene. It can be called in the middle of another move: every curtain goes on from
 * where it is, and only the newest call cleans up.
 */
async function go(next: StageScene, overlay: Overlay | null) {
  const mine = ++turn
  const turnOver = () => {
    if (mine === turn) front.value = { scene: next, id: overlay?.id ?? null }
  }
  const pastCorner = (x: number) => {
    if (x >= cornerX.value && front.value.scene !== next) turnOver()
  }
  const old = playedCurtains()
  const live = liveCurtain.value
  const fromPicture = [...old, ...(live ? [live] : [])].some(curtain => curtain.share() > 0.5)
  onAir.value = next
  shownId.value = overlay?.id ?? null
  moving.value = true
  const seen = props.mirror && fromPicture && isPictureScene(next) ? copy.value?.canvas : null
  if (seen && leaving.value && leavingPicture.value) {
    // The desk has only one picture, so the old one is kept as a still and the line takes it away.
    leavingPicture.value.getContext('2d')?.drawImage(seen, 0, 0, 480, 270)
    leaving.value.set(1)
    await new Promise(resolve => setTimeout(resolve, COPY_LAG_MS))
    if (mine === turn) await leaving.value?.wipeOut(pastCorner)
    if (mine === turn) leaving.value?.set(0)
    turnOver()
  } else if (overlay) {
    played.add(overlay.id)
    lastZ += 1
    overlays.value = overlays.value.map(item =>
      item.id === overlay.id ? { ...item, z: lastZ } : item,
    )
    await nextTick()
    const curtain = curtains.get(overlay.id)
    // A thin line draws one picture over another; in front of a board it comes up.
    if (fromPicture) await curtain?.wipeIn(pastCorner)
    else {
      turnOver()
      await curtain?.fade(1)
    }
    turnOver()
  } else if (isPictureScene(next) && livePicture.value) {
    if (fromPicture && old.length) {
      if (old.some(curtain => curtain.covers())) live?.set(1)
      else void live?.fade(1)
      await Promise.all(old.map(curtain => curtain.wipeOut(pastCorner)))
      turnOver()
    } else {
      turnOver()
      await nextTick()
      await Promise.all([liveCurtain.value?.fade(1), ...old.map(curtain => curtain.fade(0))])
    }
  } else {
    backdrop.value?.refresh()
    turnOver()
    if (old.some(curtain => curtain.covers())) live?.set(0)
    await Promise.all([live?.fade(0), ...old.map(curtain => curtain.fade(0))])
  }
  if (mine !== turn) return
  moving.value = false
  dropOverlays(item => played.has(item.id) && item.id !== overlay?.id)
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
onUnmounted(() => (turn += 1))

const live = ref(false)
const delay = ref<number | null>(null)
/** The live picture stays connected behind the other scenes, so going back to it is instant. */
const small = computed(() => Boolean(props.still || props.mirror))
const holdLive = computed(() => !small.value && liveCaptureId(props.match) !== null)
const liveMounted = ref(false)
watch(
  () => holdLive.value || isPictureScene(onAir.value),
  needed => {
    if (needed) liveMounted.value = true
  },
  { immediate: true },
)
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
    (scene.value.kind === 'reel' || scene.value.kind === 'rally') && isDecided.value,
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
const player = computed(() =>
  scene.value.kind === 'player' && props.analytics
    ? stagePlayer(props.analytics, scene.value.rosterEntryId)
    : null,
)
const playerPoints = computed(() => {
  if (!player.value || !props.analytics) return 0
  const { home, away } = stageLeaders(props.match, props.analytics)
  return [...home, ...away].find(item => item.id === player.value?.id)?.points ?? 0
})
const playerOnCourt = ref(false)
const pose = computed<TeamsPose>(() => {
  switch (look.value.kind) {
    // The card has the names on its own picture.
    case 'card':
      return 'hidden'
    case 'player':
      return player.value?.teamId === props.match.teams[1]?.id ? 'away' : 'home'
    case 'sets':
    case 'teams':
    case 'flow':
    case 'leaders':
    case 'split':
      return 'board'
    default:
      return props.cue.scorebug ? 'corner' : 'hidden'
  }
})
const NO_ROUTES: StagePlayerCard['routes'] = []
const routes = computed(() =>
  player.value && playerOnCourt.value ? player.value.routes : NO_ROUTES,
)
const caption = computed(() => {
  if (pose.value !== 'corner' || !score.value) return null
  const onLive = scene.value.kind === 'live' && isLive.value
  return {
    set: `第 ${score.value.setNumber} 局`,
    note: onLive ? '直播' : shownRally.value ? '回放' : '',
    live: onLive,
    delay: onLive ? (small.value ? (props.delayS ?? null) : delay.value) : null,
    score: onLive ? scoreProgressText(props.match) : null,
  }
})

/** The big screen plays every newly analysed rally once; only it decides that. */
const known = new Set<string>()
watch(
  [() => playableRallies(props.match), () => props.catchUp ?? 0] as const,
  ([rallies, turn], before) => {
    if (small.value || !turn) return
    if (turn !== before[1]) {
      for (const rally of rallies) known.add(rally.id)
      return
    }
    const cut = rallies.filter(rally => !known.has(rally.id))
    const fresh = cut.filter(rally => rally.submission.analysis?.status === 'completed')
    for (const rally of fresh) known.add(rally.id)
    if (!props.cue.autoReplay) return
    const newest = cut.at(-1)
    const url = newest && rallyClipUrl(newest)
    // Its analysis takes a little longer than the clip, so the clip is here by then.
    if (url) prefetchClips([url], 'soon')
    const latest = fresh.at(-1)
    if (latest && !wanted.value && onAir.value.kind === 'live')
      show({ kind: 'rally', rallyId: latest.id }, true)
  },
  { immediate: true },
)

/** The live scene comes back by itself. Something that is still loading goes on air later. */
function ended(id: number) {
  if (props.still || shownId.value !== id) return
  if (props.cue.playback.after !== 'match' && !automatic.has(id)) held.value = id
  else void go({ kind: 'live' }, null)
}
/** A replay that stands on its last picture. */
const held = ref<number | null>(null)
watch(
  () => props.cue.playback.after,
  after => {
    if (after === 'match' && held.value !== null && held.value === shownId.value)
      void go({ kind: 'live' }, null)
    held.value = null
  },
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
        card: '對戰卡',
        split: '分割畫面',
        sets: '局數比分',
        teams: '兩隊比較',
        flow: '本局走勢',
        leaders: '得分排行',
      }[current.kind]
  }
})
watch(label, value => emit('showing', value), { immediate: true })
watch(onAir, value => emit('scene', value), { immediate: true })

/** The video the audience sees now, or the one behind the board. */
function videoOnScreen() {
  const footage = frame.value?.querySelector<HTMLVideoElement>('.matchup-scene video')
  if (look.value.kind === 'card' && footage?.readyState) return footage
  const curtain = shownId.value === null ? liveCurtain.value : curtains.get(shownId.value)
  return (
    [...(curtain?.root?.querySelectorAll('video') ?? [])].findLast(
      video => video.readyState >= 2 && video.videoWidth > 0 && !video.closest('.waiting, .hidden'),
    ) ?? null
  )
}
/** The arena is the picture that was there before the board. */
function arena() {
  if (small.value) return copy.value?.canvas ?? null
  const leaving = overlays.value.findLast(overlay => played.has(overlay.id))
  const curtain = leaving ? curtains.get(leaving.id) : liveCurtain.value
  const videos = [...(curtain?.root?.querySelectorAll('video') ?? [])]
  return videos.findLast(video => video.readyState >= 2 && !video.closest('.waiting')) ?? null
}
const split = useTemplateRef<{ root: HTMLElement | null }>('split')
defineExpose({
  videoOnScreen,
  /** Holds everything that moves, when that is more than one video. */
  copyHost: () => (onAir.value.kind === 'split' ? (split.value?.root ?? null) : null),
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
    decided: isDecided.value,
    live: isLive.value,
  }),
})
</script>

<template>
  <div ref="frame" class="stage-frame">
    <div
      class="stage stage-type"
      :class="{ still }"
      :style="{
        ...STAGE_TIMES,
        transform: `translate(-50%, -50%) scale(${scale})`,
        '--home': cue.colors.home,
        '--away': cue.colors.away,
      }"
    >
      <StageBackdrop
        ref="backdrop"
        :picture="arena"
        :visible="moving || !isPictureScene(look)"
        :frozen="small || level >= STAGE_LEVEL.calm"
      />
      <StageCourt
        :color="cue.colors[pose === 'away' ? 'away' : 'home']"
        :routes="routes"
        :covered="scene.kind !== 'player' || !playerOnCourt"
        :still="still"
        :calm="mirror || level >= STAGE_LEVEL.calm"
        :scale="scale"
      />
      <Transition name="board">
        <StagePlayer
          v-if="scene.kind === 'player' && player"
          :key="player.id"
          :match="match"
          :player="player"
          :points="playerPoints"
          :still="small"
          :style="{ '--kit': cue.colors[pose === 'away' ? 'away' : 'home'] }"
          @court="playerOnCourt = $event"
        />
        <StageMatchup
          v-else-if="look.kind === 'card'"
          key="card"
          ref="matchup"
          class="matchup-scene"
          :match="match"
          :analytics="analytics"
          :still="still"
          :mirror="mirror"
          :picture="picture"
          :calm="level >= STAGE_LEVEL.calm"
        />
        <StageSplit
          v-else-if="look.kind === 'split'"
          ref="split"
          :key="JSON.stringify(look)"
          :match="match"
          :analytics="analytics"
          :scene="look"
          :layers="layers"
          :colors="cue.colors"
          :level="level"
          :playback="cue.playback"
          :still="still"
          :mirror="mirror"
          :picture="picture"
        />
        <StageBoards
          v-else-if="!isPictureScene(look)"
          :key="JSON.stringify(look)"
          :match="match"
          :analytics="analytics"
          :scene="look"
        />
      </Transition>
      <StageCurtain v-if="liveMounted" ref="liveCurtain" hidden :still="still" class="live-curtain">
        <StagePicture v-if="small" ref="copy" :picture="picture ?? null" />
        <StageLive
          v-else
          v-model:position="reelPosition"
          :match="match"
          :paused="!holdLive && onAir.kind !== 'live' && !moving"
          :on-air="onAir.kind === 'live'"
          :stops="cue.playback.matchEnd === 'stop'"
          :rate="cue.playback.rate"
          :overlay="{ match, analytics, layers, colors: cue.colors, level }"
          @live="live = $event"
          @delay="delay = $event"
          @rally="matchRally = $event"
          @picture="livePicture = $event"
        />
      </StageCurtain>
      <StageCurtain
        v-for="overlay in overlays"
        :key="overlay.id"
        :ref="
          node => (node ? curtains.set(overlay.id, node as Curtain) : curtains.delete(overlay.id))
        "
        hidden
        :still="still"
        :style="{ zIndex: overlay.z }"
      >
        <StageRally
          v-if="overlay.scene.kind === 'rally'"
          :match="match"
          :analytics="analytics"
          :rally-id="overlay.scene.rallyId"
          :rate="cue.playback.rate"
          :again="repeats(overlay)"
          @restarted="decided.delete(overlay.id)"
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
          :match="match"
          :analytics="analytics"
          :scene="overlay.scene"
          :again="repeats(overlay)"
          :playing="played.has(overlay.id) && !still"
          :early="overlay.stored"
          :wait="wait"
          :titled-low="pose === 'corner' && cue.corner === 'right'"
          :layers="layers"
          :colors="cue.colors"
          :level="level"
          :still="still"
          @state="onLoad(overlay.id, { state: $event })"
          @progress="onLoad(overlay.id, { progress: $event })"
          @moment="onMoment(overlay.id, $event)"
          @decided="decided.add(overlay.id)"
          @ended="ended(overlay.id)"
        />
      </StageCurtain>
      <StageCurtain v-if="mirror" ref="leaving" hidden :style="{ zIndex: FIRST_Z }">
        <canvas ref="leavingPicture" class="leaving" width="480" height="270" />
      </StageCurtain>
      <StageTeams
        v-if="score"
        class="above"
        :score="score"
        :pose="pose"
        :corner="cue.corner"
        :figure="scene.kind === 'flow' ? 'points' : 'sets'"
      />
      <Transition name="caption">
        <div v-if="caption" class="caption above" :class="cue.corner">
          {{ caption.set
          }}<b v-if="caption.note" :class="{ live: caption.live }">{{ caption.note }}</b
          ><span v-if="caption.delay !== null">延遲 {{ caption.delay.toFixed(1) }} 秒</span>
          <small v-if="caption.score">{{ caption.score }}</small>
        </div>
      </Transition>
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
.leaving {
  width: 100%;
  height: 100%;
}
</style>

<style scoped>
.stage-frame {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--ink);
}
.live-curtain {
  z-index: 1;
}
.above {
  z-index: 1000000;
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
.caption {
  position: absolute;
  top: 156px;
  left: 48px;
  overflow: hidden;
  border-radius: 3px;
  background: #15181d;
  color: #d5dbe2;
  font-size: 21px;
  font-weight: 550;
  line-height: 36px;
}
.caption {
  padding-left: 16px;
}
.caption.right {
  right: 48px;
  left: auto;
}
.caption b {
  display: inline-block;
  margin-left: 14px;
  padding: 0 14px;
  background: #ffffff1f;
  font-weight: 600;
}
.caption span {
  padding: 0 14px;
}
.caption small {
  display: block;
  padding-right: 16px;
  color: #aeb7c2;
  font-size: 18px;
  line-height: 30px;
}
.caption b.live {
  background: var(--onair);
  color: #fff;
}
.caption-enter-active {
  transition: clip-path var(--board-in) var(--board-delay);
}
.caption-leave-active {
  transition: opacity var(--layer);
}
.caption-enter-from {
  clip-path: inset(0 100% 0 0);
}
.caption-enter-to {
  clip-path: inset(0);
}
.caption-leave-to {
  opacity: 0;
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
