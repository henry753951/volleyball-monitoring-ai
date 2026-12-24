<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import '@fontsource-variable/noto-sans-tc/wght.css'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coachDomain'
import { isPictureScene, sameScene, type StageCue, type StageScene } from '~/lib/stageLink'
import type { CourtViewName } from '~/lib/courtCamera'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import {
  REEL_LABELS,
  stageLeaders,
  stageMoments,
  stageSheets,
  type StageMoment,
} from '~/utils/stageHighlights'
import {
  liveCaptureId,
  playableRallies,
  stagePlayer,
  stageScore,
  type StagePlayerCard,
  type StageScore,
} from '~/utils/stagePresentation'
import type { Opening } from './StageCurtain.vue'
import type StageCurtain from './StageCurtain.vue'
import type { TeamsPose } from './StageTeams.vue'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  cue: StageCue
  /** The preview shows a scene without the move that leads to it. */
  still?: boolean
}>()
const emit = defineEmits<{ showing: [label: string]; scene: [value: StageScene] }>()

const frame = useTemplateRef<HTMLElement>('frame')
const { width, height } = useElementSize(frame)
const scale = computed(
  () => Math.min(width.value / STAGE_WIDTH, height.value / STAGE_HEIGHT) || 0.0001,
)

const scene = shallowRef<StageScene>(props.cue.scene)

/* Every scene is either a picture or a place above the court. */
const VIEWS: Partial<Record<StageScene['kind'], CourtViewName>> = {
  card: 'intro',
  sets: 'board',
  teams: 'board',
  leaders: 'board',
  flow: 'board',
  player: 'player',
}
const view = ref<CourtViewName>(VIEWS[scene.value.kind] ?? 'intro')
const FULL: Opening = [0, STAGE_WIDTH]

/* Pictures played over the live one. The last one is on top; an old one goes once it is covered. */
interface Overlay {
  id: number
  scene: Extract<StageScene, { kind: 'rally' | 'reel' }>
}
type Curtain = InstanceType<typeof StageCurtain>
const overlays = shallowRef<Overlay[]>([])
const curtains = new Map<number, Curtain>()
const liveCurtain = useTemplateRef<Curtain>('liveCurtain')
const waiting = new Map<number, () => void>()
const PATIENCE_MS = 1_500
let lastId = 0
let turn = 0

function overlayFor(next: StageScene): Overlay | null {
  return next.kind === 'rally' || next.kind === 'reel' ? { id: ++lastId, scene: next } : null
}
const first = overlayFor(scene.value)
if (first) overlays.value = [first]

/** The first frame, or a short while: nothing may be opened on a black picture. */
function firstFrame(id: number) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(resolve, PATIENCE_MS)
    waiting.set(id, () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/** What is on its way to the screen; it differs from `scene` while a replay is still loading. */
let target = scene.value
/** The overlay on screen, if the scene is one. */
let shown = first?.id ?? null

async function show(next: StageScene) {
  if (sameScene(next, target)) return
  target = next
  const mine = ++turn
  liveCurtain.value?.finish()
  for (const overlay of overlays.value) curtains.get(overlay.id)?.finish()
  // Whatever was still loading has been overtaken.
  const top = overlays.value.find(overlay => overlay.id === shown)
  overlays.value = top ? [top] : []
  waiting.clear()
  if (sameScene(next, scene.value)) return
  const fromPicture = isPictureScene(scene.value)

  const overlay = overlayFor(next)
  if (overlay) {
    overlays.value = [...(top ? [top] : []), overlay]
    if (!props.still) await firstFrame(overlay.id)
    if (mine !== turn) return
    scene.value = next
    shown = overlay.id
    const curtain = curtains.get(overlay.id)
    // A thin line draws one picture over another; from a board the picture comes into focus.
    if (fromPicture) await curtain?.move([0, 0], FULL)
    else await curtain?.pull(0, 1)
    if (mine === turn) overlays.value = [overlay]
    return
  }

  shown = null
  scene.value = next
  if (next.kind === 'live') {
    if (fromPicture && top) {
      liveCurtain.value?.set(1)
      await curtains.get(top.id)?.move(FULL, [STAGE_WIDTH, STAGE_WIDTH])
    } else {
      overlays.value = []
      await nextTick()
      await liveCurtain.value?.pull(0, 1)
    }
    if (mine === turn) overlays.value = []
    return
  }

  view.value = VIEWS[next.kind] ?? 'intro'
  if (!fromPicture) {
    overlays.value = []
    return
  }
  await nextTick()
  if (top) liveCurtain.value?.set(0)
  await (top ? curtains.get(top.id) : liveCurtain.value)?.pull(1, 0)
  if (mine === turn) overlays.value = []
}
watch(
  () => props.cue,
  (cue, previous) => {
    // Changing an option must not bring back a replay that has already ended.
    if (cue.sceneId !== previous.sceneId) void show(cue.scene)
  },
)
onUnmounted(() => (turn += 1))

const live = ref(false)
/** The live picture stays connected behind the other scenes, so going back to it is instant. */
const holdLive = computed(() => !props.still && liveCaptureId(props.match) !== null)
const showsLive = computed(() => scene.value.kind === 'live' || holdLive.value)
/** The match goes on where another scene interrupted it. */
const liveMounted = ref(showsLive.value)
watch(showsLive, shown => {
  if (shown) liveMounted.value = true
})
const reelPosition = ref(0)
const matchRally = shallowRef<CoachRally | null>(null)
const decided = ref(false)
const moment = shallowRef<StageMoment | null>(null)
watch(scene, () => (decided.value = false))
const shownRally = computed(() => {
  const current = scene.value
  const id = current.kind === 'rally' ? current.rallyId : moment.value?.rallyId
  if (current.kind === 'rally' || current.kind === 'reel')
    return props.match.rallies.find(rally => rally.id === id) ?? null
  return current.kind === 'live' ? matchRally.value : null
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
    scene.value.kind === 'reel' || (scene.value.kind === 'rally' && decided.value),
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
  switch (scene.value.kind) {
    case 'card':
      return 'card'
    case 'player':
      return player.value?.teamId === props.match.teams[1]?.id ? 'away' : 'home'
    case 'sets':
    case 'teams':
    case 'flow':
    case 'leaders':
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
  const { kind } = scene.value
  return {
    set: `第 ${score.value.setNumber} 局`,
    note: kind === 'live' && live.value ? '直播' : shownRally.value ? '回放' : '',
    live: kind === 'live' && live.value,
  }
})

/** The longest rally of the match, played on the floor while the teams are introduced. */
const NO_FLIGHT: { x: number; y: number; at: number }[] = []
const flight = computed(() => {
  if (scene.value.kind !== 'card' || !props.analytics) return NO_FLIGHT
  const longest = stageMoments(props.match, props.analytics).toSorted(
    (left, right) => right.contacts - left.contacts,
  )[0]
  return (props.analytics.action_events ?? [])
    .filter(event => event.rally_id === longest?.rallyId)
    .flatMap(event =>
      event.route_start
        ? [{ ...event.route_start, at: Number(event.anchor_time_us) / 1_000_000 }]
        : [],
    )
    .toSorted((left, right) => left.at - right.at)
})

const known = new Set(playableRallies(props.match).map(rally => rally.id))
watch(
  () => playableRallies(props.match),
  rallies => {
    const fresh = rallies.filter(
      rally => !known.has(rally.id) && rally.submission.analysis?.status === 'completed',
    )
    for (const rally of fresh) known.add(rally.id)
    const latest = fresh.at(-1)
    if (latest && !props.still && props.cue.autoReplay && scene.value.kind === 'live')
      void show({ kind: 'rally', rallyId: latest.id })
  },
)

function ended(id: number) {
  if (!props.still && overlays.value.at(-1)?.id === id) void show({ kind: 'live' })
}

const label = computed(() => {
  const current = scene.value
  const rally = shownRally.value?.display_ordinal ?? '—'
  switch (current.kind) {
    case 'player':
      return player.value ? `#${player.value.jersey} ${player.value.name}` : '球員'
    case 'rally':
      return `第 ${rally} 回合回放`
    case 'reel':
      return REEL_LABELS[current.reel]
    case 'live':
      if (holdLive.value) return live.value ? '直播' : '正在連接直播'
      return `比賽回放 第 ${rally} 回合`
    default:
      return {
        card: '對戰卡',
        sets: '局數比分',
        teams: '兩隊比較',
        flow: '本局走勢',
        leaders: '得分排行',
      }[current.kind]
  }
})
watch(label, value => emit('showing', value), { immediate: true })
// A replay goes back to the match by itself, so the director cannot tell from the last cue.
watch(scene, value => emit('scene', value), { immediate: true })
</script>

<template>
  <div ref="frame" class="stage-frame">
    <div
      class="stage stage-type"
      :class="{ still }"
      :style="{
        transform: `translate(-50%, -50%) scale(${scale})`,
        '--home': cue.colors.home,
        '--away': cue.colors.away,
      }"
    >
      <StageBackdrop />
      <StageCourt
        :view="view"
        :color="cue.colors[pose === 'away' ? 'away' : 'home']"
        :routes="routes"
        :flight="flight"
        :covered="isPictureScene(scene) || (scene.kind === 'player' && !playerOnCourt)"
        :still="still"
      />
      <Transition name="board">
        <StagePlayer
          v-if="scene.kind === 'player' && player"
          :key="player.id"
          :match="match"
          :player="player"
          :points="playerPoints"
          :still="still"
          :style="{ '--kit': cue.colors[pose === 'away' ? 'away' : 'home'] }"
          @court="playerOnCourt = $event"
        />
        <StageBoards
          v-else-if="!isPictureScene(scene)"
          :key="JSON.stringify(scene)"
          :match="match"
          :analytics="analytics"
          :scene="scene"
        />
      </Transition>
      <StageCurtain
        v-if="liveMounted"
        ref="liveCurtain"
        :initial="FULL"
        :blurred="scene.kind !== 'live'"
        :still="still"
      >
        <StageLive
          v-model:position="reelPosition"
          :match="match"
          :paused="!holdLive && scene.kind !== 'live'"
          @live="live = $event"
          @rally="matchRally = $event"
        />
      </StageCurtain>
      <StageCurtain
        v-for="overlay in overlays"
        :key="overlay.id"
        :ref="
          node => (node ? curtains.set(overlay.id, node as Curtain) : curtains.delete(overlay.id))
        "
        :initial="FULL"
        :blurred="overlay !== first"
        :still="still"
      >
        <StageRally
          v-if="overlay.scene.kind === 'rally'"
          :match="match"
          :analytics="analytics"
          :rally-id="overlay.scene.rallyId"
          @ready="waiting.get(overlay.id)?.()"
          @decided="decided = true"
          @ended="ended(overlay.id)"
        />
        <StageReel
          v-else-if="analytics"
          :match="match"
          :analytics="analytics"
          :scene="overlay.scene"
          :still="still"
          @ready="waiting.get(overlay.id)?.()"
          @moment="moment = $event"
          @ended="ended(overlay.id)"
        />
      </StageCurtain>
      <StageTeams
        v-if="score"
        :score="score"
        :pose="pose"
        :figure="scene.kind === 'flow' ? 'points' : 'sets'"
        :still="still"
      />
      <Transition name="caption">
        <div v-if="caption" class="caption">
          {{ caption.set
          }}<b v-if="caption.note" :class="{ live: caption.live }">{{ caption.note }}</b>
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
</style>

<style scoped>
.stage-frame {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #000;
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
  height: 36px;
  display: flex;
  align-items: center;
  overflow: hidden;
  border-radius: 3px;
  background: #0b0d10d1;
  color: #d5dbe2;
  font-size: 21px;
  font-weight: 550;
  line-height: 36px;
}
.caption {
  padding-left: 16px;
}
.caption b {
  margin-left: 14px;
  padding: 0 14px;
  background: #ffffff1f;
  font-weight: 600;
}
.caption b.live {
  background: var(--onair);
  color: #fff;
}
.caption-enter-active {
  transition: clip-path 0.4s 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}
.caption-leave-active {
  transition: clip-path 0.12s;
}
.caption-enter-from,
.caption-leave-to {
  clip-path: inset(0 100% 0 0);
}
.caption-enter-to,
.caption-leave-from {
  clip-path: inset(0);
}
.board-leave-active {
  transition: opacity 0.22s;
}
.board-leave-to {
  opacity: 0;
}
.still :deep(*) {
  animation-duration: 1ms !important;
  animation-delay: 0s !important;
}
@media (prefers-reduced-motion: reduce) {
  .stage :deep(*) {
    animation-duration: 1ms !important;
    animation-delay: 0s !important;
  }
}
</style>
