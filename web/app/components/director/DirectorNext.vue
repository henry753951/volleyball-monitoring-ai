<script setup lang="ts">
import { useElementSize, useIntervalFn } from '@vueuse/core'
import { ChevronDown, ListVideo, Pause, Play } from 'lucide-vue-next'
import type StageRally from '~/components/stage/StageRally.vue'
import { createReplayClock } from '~/utils/replay/replayClock'

import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/director/useDirectorStatus'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import {
  DEFAULT_CUE,
  sameScene,
  type StageCue,
  type StagePlayback,
  type StageScene,
} from '~/lib/stage/stageLink'
import { PREVIEW_MOTION } from '~/composables/replay/useMotionSettings'
import { directorHighlight } from '~/utils/director/directorPlayback'
import { lookParts, lookReplays } from '~/utils/director/scenarios'
import { motionEnabled } from '~/utils/replay/motionLayers'
import { cueWord } from '~/utils/director/cueWord'
import { ENOUGH_BALLS, isIn, sceneSpots, type ZonesScene } from '~/utils/court/courtZones'
import { rallyStories, storyTitle } from '~/utils/match/rallyStory'
import { showShare } from '~/utils/director/directorStatus'
import type { ScoutRow } from '~/utils/scout/scouting'
import {
  attackersScene,
  connectionsScene,
  distributionScene,
  EVERYTHING,
  settersOf,
  type ScoutPick,
} from '~/utils/stage/stageDistribution'
import { withShownScore } from '~/utils/stage/shownScore'
import type { StageSheet } from '~/utils/stage/stageHighlights'
import { rallyClipUrl, stageTeams } from '~/utils/stage/stagePresentation'
import { holdClip } from '~/composables/media/useClipStore'

/** What was picked: how it will look, the few things that can be chosen for it, and the button. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  compact?: boolean
  expanded?: boolean
  selected?: boolean
  desk: DirectorDesk
  status: DirectorStatusState
  asked: boolean
  title: string
  playable: readonly CoachRally[]
  sheets: readonly StageSheet[]
  live: boolean
  scouting: readonly ScoutRow[]
  /** The details of the look are open. */
  trying?: boolean
}>()
const emit = defineEmits<{ take: []; browse: [] }>()
const { link, next, air, transport, choose, setPlayback, startFrom, setNumber } = props.desk
const { clip, health, waiting } = props.status
const featured = computed(() => {
  const scene = next.value
  const teams = stageTeams(props.match)
  if (!teams || !props.analytics) return []
  return (['home', 'away'] as const).flatMap(side => {
    const id =
      scene.kind === 'connections'
        ? scene[side]?.first?.receiver
        : scene.kind === 'distribution'
          ? scene[side]?.first?.setter
          : scene.kind === 'attackers'
            ? scene[side]?.first?.attacker
            : null
    if (!id) return []
    const player = props.analytics?.players.find(
      p => p.roster_entry_id === id && p.team_id === teams[side].id,
    )
    if (!player) return []
    return [
      {
        id,
        label:
          teams[side].name +
          ' ' +
          (player.jersey_number ? '#' + player.jersey_number : player.name),
      },
    ]
  })
})
// The phone shows only one monitor. Warm the next clip in the shared store
// without starting a second player while the director watches the programme.
watch(
  () => {
    const scene = next.value
    if (!props.compact || !props.desk.autoQueued.value || scene.kind !== 'rally') return null
    const rally = props.playable.find(item => item.id === scene.rallyId)
    return rally && rallyClipUrl(rally)
  },
  (url, _, cleanup) => {
    if (url) cleanup(holdClip(url))
  },
  { immediate: true },
)
const settings = defineModel<boolean>('settings', { required: true })
const { look, seen, solo, active, changed, pending } = props.desk.look
const saver = useDataSaver()
// The film plays outside a programme; what is drawn on it still needs a screen to be placed on.
provideStageLayout()
// Everything drawn in here shows the look that is tried out, not the one on air.
provide(
  PREVIEW_MOTION,
  computed(() => seen.value.motion),
)
const second = computed(() => {
  const scene = next.value
  const selected =
    scene.kind === 'rally' ? props.match.rallies.find(rally => rally.id === scene.rallyId) : null
  // A paired phone cannot observe the screen's local data-saver setting.
  const saving =
    link.remote.status.value !== 'paired' &&
    saver.active.value &&
    (saver.mode.value === 'on' || !motionEnabled(look.value.motion))
  return directorHighlight(
    scene,
    look.value.layers.on ? lookReplays(look.value, 'stage') : [],
    selected?.submission.analysis?.status,
    saving,
  )
})

const shownMatch = computed(() => withShownScore(props.match, link.cue.value.score))
const cue = computed<StageCue>(() => {
  const { scorebug, corner, colors, playback, reel } = link.cue.value as StageCue
  const id = JSON.stringify(next.value)
  return {
    ...DEFAULT_CUE,
    scorebug,
    corner,
    colors: kitsOf(props.match.id, colors),
    playback,
    reel,
    id,
    sceneId: id,
    scene: next.value,
  }
})
/** Behind a replay the copy shows that replay, not the match. */
const picture = computed(() =>
  next.value.kind !== 'live' || air.value?.kind === 'rally' || air.value?.kind === 'reel'
    ? null
    : link.picture.value,
)
/**
 * The big screen loads the next clip onto this computer; the preview takes that copy. Asking for it
 * here too would take half of the line. An answer that never comes must not keep it empty.
 */
const ANSWER_MS = 3_000
const stageLoads = computed(() => {
  if (!link.connected.value || !health.value || link.remote.status.value === 'paired') return false
  const { state } = clip.value
  return (
    (air.value !== null && sameScene(air.value, next.value)) ||
    state === 'loading' ||
    (state === 'checking' && health.value.at - props.desk.pickedAt.value < ANSWER_MS)
  )
})
/**
 * The rally that plays in the preview. The desk only plays one while a look is tried out: a second
 * video would cost the big screen on the same computer its smoothness.
 */
const film = computed(() => {
  const scene = next.value
  if (props.compact) return scene.kind === 'rally' ? scene.rallyId : null
  if (!props.trying && !pending.value && !changed.value.length) return null
  if (scene.kind === 'rally') return scene.rallyId
  const now = transport.value
  return scene.kind === 'live' && now?.kind === 'match' ? now.rallyId : null
})
// Keep the queued rally and its controls local, even on a paired phone.
const preview = useTemplateRef<InstanceType<typeof StageRally>>('preview')
const frame = useTemplateRef<HTMLDivElement>('frame')
const { width } = useElementSize(frame)
const clock = createReplayClock()
const paused = ref(false)
const duration = ref(0)
const failed = ref(false)
function syncPreview() {
  const current = preview.value?.transport()
  paused.value = current?.paused ?? false
  duration.value = current?.duration ?? 0
  clock.seconds.value = current?.at ?? 0
}
/** Around the hit that decides: that is where every result of the analysis has something to show. */
const BEFORE_HIT_S = 0.9
const AFTER_HIT_S = 1.3
const moment = computed(() => {
  const hits = (props.analytics?.action_events ?? []).filter(hit => hit.rally_id === film.value)
  const best =
    hits.find(hit => hit.wins_rally) ??
    hits.findLast(hit => hit.action_key === 'spike') ??
    hits.at(-1)
  return best ? Number(best.anchor_time_us) / 1_000_000 : null
})
/** While a switch is under the mouse the preview goes round and round there. */
function aroundHit() {
  const at = moment.value
  if (at === null || !solo.value || !duration.value) return
  const from = Math.max(0, at - BEFORE_HIT_S)
  const now = clock.seconds.value
  if (now < from - 0.3 || now > Math.min(duration.value - 0.25, at + AFTER_HIT_S))
    preview.value?.control({ action: 'seek', at: from })
}
watch(solo, aroundHit)
watch(() => clock.seconds.value, aroundHit)
function togglePreview() {
  preview.value?.control({ action: 'toggle' })
  syncPreview()
}
const poll = useIntervalFn(syncPreview, 200, { immediate: false })
watch(preview, player => {
  failed.value = false
  if (player) poll.resume()
  else poll.pause()
  syncPreview()
})
const already = computed(() => air.value !== null && sameScene(air.value, next.value))
const again = computed(() => already.value && transport.value?.kind !== 'still')
const word = computed(() => (link.connected.value ? '播出' : '預演'))
const button = computed(() => {
  if (waiting.value) return { title: '載好就播出', note: showShare(clip.value.progress), off: true }
  if (clip.value.state === 'failed') return { title: '這段影片讀不到', note: '換一段', off: true }
  if (again.value) return { title: '再播一次', note: '', off: false }
  if (already.value) return { title: '正在畫面上', note: '', off: true }
  return {
    title: word.value,
    note: clip.value.state === 'loading' ? `載入 ${showShare(clip.value.progress)}` : '',
    off: !props.asked,
  }
})

/* A rally says in words what it is, so nobody has to play it to know. */
const story = computed(() => {
  const scene = next.value
  return scene.kind === 'rally'
    ? (rallyStories(props.match, props.analytics).find(item => item.rallyId === scene.rallyId) ??
        null)
    : null
})
const names = computed(() => ({
  home: props.match.teams[0]?.name ?? '',
  away: props.match.teams[1]?.name ?? '',
}))
/* As everywhere on the desk: a press on what is chosen already puts it on air. */
let chosenBefore: Element | null = null
const optionAt = (event: Event) =>
  (event.target as Element).closest('.ui-tabs__trigger[aria-pressed]')
function press(event: Event) {
  const option = optionAt(event)
  chosenBefore = option?.getAttribute('aria-pressed') === 'true' ? option : null
}
function pressed(event: Event) {
  // The settings of the match itself are no pictures.
  if (
    !props.compact &&
    next.value.kind !== 'live' &&
    !button.value.off &&
    chosenBefore &&
    optionAt(event) === chosenBefore
  )
    emit('take')
  chosenBefore = null
}
/** Under the mouse: what a press on this option does. */
const over = shallowRef<Element | null>(null)
const overWord = computed(() => {
  // Read again after a press, when another option is the chosen one.
  const state = { next: next.value.kind !== 'live', air: already.value }
  if (!over.value || !state.next) return ''
  const chosen = over.value === chosenOver.value
  return chosen ? (state.air ? '播出中' : cueWord(state)) : cueWord({ next: false, air: false })
})
const chosenOver = shallowRef<Element | null>(null)
function hover(event: PointerEvent) {
  over.value = event.pointerType === 'mouse' ? optionAt(event) : null
  readChosen()
}
function readChosen() {
  chosenOver.value = over.value?.getAttribute('aria-pressed') === 'true' ? over.value : null
}
watch(next, readChosen, { flush: 'post' })

const teams = computed(() => stageTeams(props.match))
/* The match played back */
const rallies = computed(() =>
  props.playable.map(rally => ({
    value: rally.id,
    label: `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球`,
  })),
)
const from = ref('')
watch(from, id => id && startFrom(id))
const matchEnd = computed({
  get: () => link.cue.value.playback.matchEnd as string,
  set: value => setPlayback({ matchEnd: value as StagePlayback['matchEnd'] }),
})
/* One set */
const sets = computed(() =>
  props.sheets.map(sheet => ({
    value: String(sheet.setNumber),
    label: `第 ${sheet.setNumber} 局`,
  })),
)
const set = computed({
  get: () =>
    String((next.value.kind === 'flow' ? next.value.setNumber : null) ?? sets.value.at(-1)?.value),
  set: value => {
    setNumber.value = Number(value)
    choose({ kind: 'flow', setNumber: Number(value) })
  },
})
/* Where the balls come down */
const zones = computed(() => (next.value.kind === 'zones' ? next.value : null))
const change = (part: Partial<ZonesScene>) =>
  zones.value && choose({ ...zones.value, ...part } as StageScene)
const zoneSide = computed({
  get: () => zones.value?.side ?? 'home',
  // Pressed on the side that is chosen already, it must not lose the player.
  set: value =>
    value !== zones.value?.side && change({ side: value as 'home' | 'away', rosterEntryId: null }),
})
const zoneShow = computed({
  get: () => (zones.value?.show ?? 'attack') as string,
  // Where a team loses its points is about no single player.
  set: value =>
    change({
      show: value as ZonesScene['show'],
      ...(value === 'weak' ? { rosterEntryId: null } : {}),
    }),
})
const SHOWS = [
  { value: 'attack', label: '殺球' },
  { value: 'serve', label: '發球' },
  { value: 'weak', label: '失分' },
]
const sides = computed(() => [
  { value: 'home', label: teams.value?.home.name ?? '' },
  { value: 'away', label: teams.value?.away.name ?? '' },
])
const zoneCut = computed({
  get: () => (zones.value?.fine ? 'fine' : 'nine'),
  set: value => change({ fine: value === 'fine' }),
})
const speeds = computed(() => (next.value.kind === 'speeds' ? next.value : null))
const speedShow = computed({
  get: () => (speeds.value?.show ?? 'both') as string,
  set: value =>
    choose({
      kind: 'speeds',
      setNumber: speeds.value?.setNumber ?? null,
      ...(value === 'both' ? {} : { show: value }),
    } as StageScene),
})
const boardSet = computed({
  get: () => {
    const scene = next.value
    const set =
      scene.kind === 'speeds' || scene.kind === 'leaders'
        ? scene.setNumber
        : 'pick' in scene
          ? scene.pick?.set
          : null
    return String(set ?? 'all')
  },
  set: value => {
    const set = value === 'all' ? null : Number(value)
    const scene = next.value
    if (scene.kind === 'speeds' || scene.kind === 'leaders') choose({ ...scene, setNumber: set })
    else pickScout({ set })
  },
})
const everySet = computed(() => [{ value: 'all', label: '整場' }, ...sets.value])
/* How the teams play: which set, and whose balls */
const SCOUTS = {
  distribution: distributionScene,
  connections: connectionsScene,
  attackers: attackersScene,
} as const
const scout = computed(() => {
  const scene = next.value
  return scene.kind === 'distribution' || scene.kind === 'connections' || scene.kind === 'attackers'
    ? scene
    : null
})
const pick = computed(() => scout.value?.pick ?? EVERYTHING)
const setters = computed(() =>
  settersOf(props.match, props.analytics, props.scouting, pick.value.set),
)
const nothing = ref('')
watch(next, () => (nothing.value = ''))
function pickScout(part: Partial<ScoutPick>) {
  if (!scout.value) return
  const wanted = { ...pick.value, ...part }
  // Somebody who did not set in that set cannot stay chosen.
  const there = settersOf(props.match, props.analytics, props.scouting, wanted.set)
  for (const side of ['home', 'away'] as const)
    if (!there[side].some(item => item.id === wanted[side])) wanted[side] = null
  const scene = SCOUTS[scout.value.kind](props.match, props.analytics, props.scouting, wanted)
  if (scene) choose(scene)
  else nothing.value = '這樣選沒有紀錄'
}
const setterOf = (side: 'home' | 'away') =>
  computed({
    get: () =>
      pick.value[side] ??
      (scout.value?.kind === 'distribution' ? (scout.value[side]?.first?.setter ?? '') : 'all'),
    set: id => pickScout({ [side]: id === 'all' ? null : id }),
  })
const homeSetter = setterOf('home')
const awaySetter = setterOf('away')
const setterOptions = (side: 'home' | 'away') => [
  ...(scout.value?.kind === 'connections' ? [{ value: 'all', label: '全部舉球員' }] : []),
  ...setters.value[side].map(({ id, label }) => ({ value: id, label })),
]
/* Every ball in the air */
const routes = computed(() => (next.value.kind === 'routes' ? next.value : null))
const routeSide = computed({
  get: () => routes.value?.side ?? 'both',
  set: value =>
    routes.value &&
    value !== (routes.value.side ?? 'both') &&
    choose({
      ...routes.value,
      side: value === 'both' ? null : (value as 'home' | 'away'),
      rosterEntryId: null,
    }),
})
const routeShow = computed({
  get: () => (routes.value?.show ?? 'all') as string,
  set: value => routes.value && choose({ ...routes.value, show: value } as StageScene),
})
const ROUTES = [
  { value: 'all', label: '全部' },
  { value: 'serve', label: '發球' },
  { value: 'spike', label: '殺球' },
  { value: 'won', label: '得分' },
]
/** A board that is set up here and shows no rally. */
const ownSettings = computed(
  () =>
    scout.value !== null ||
    ['flow', 'zones', 'speeds', 'routes', 'leaders', 'sets', 'card'].includes(next.value.kind),
)
const few = computed(() => {
  if (!zones.value || !teams.value || !props.analytics) return null
  const count = sceneSpots(props.analytics, teams.value, zones.value).filter(isIn).length
  return count < ENOUGH_BALLS ? `共 ${count} 球` : null
})
</script>

<template>
  <section class="next" :class="{ compact }" aria-label="下一個">
    <header v-if="!compact">
      <b>下一個</b><span>{{ title }}</span>
    </header>
    <Teleport defer to="#director-next-slot" :disabled="!compact">
      <div
        v-if="!compact || expanded"
        ref="frame"
        class="next__picture"
        :class="{ mobile: compact, alone: solo && film }"
      >
        <StageProgram
          v-if="!compact || !film"
          :match="shownMatch"
          :analytics="analytics"
          :cue="cue"
          :picture="picture"
          :wait="stageLoads"
          still
        />
        <div
          v-if="film"
          class="preview-film"
          :class="{ ready: compact || duration }"
          :style="{ transform: 'scale(' + width / 1920 + ')' }"
        >
          <StageRally
            :key="film"
            ref="preview"
            :rally-id="film"
            :match="match"
            :analytics="analytics"
            :colors="cue.colors"
            :layers="seen.layers"
            :level="0"
            :stored="compact && desk.autoQueued.value"
            :wait="!compact && stageLoads"
            playing
            again
            allow-highlight
            @state="failed = $event === 'failed'"
          />
        </div>
        <LookChanges v-if="!solo" class="preview-changes" :changes="changed" />
        <Transition name="solo"
          ><span v-if="solo && film" class="preview-solo"
            >只看 {{ lookParts('stage').find(part => part.key === solo)?.label }}</span
          ></Transition
        >
        <span v-if="film && !duration" class="preview-loading" role="status">
          {{ failed ? '這段預覽讀不到' : '載入預覽中…' }}
        </span>
      </div>
      <div v-if="compact && expanded" class="preview-controls">
        <div v-if="second" class="preview-info">
          <div v-if="next.kind === 'rally'" class="preview-summary">
            <template v-if="story"
              ><b>{{ story.home }} : {{ story.away }}</b
              ><span>{{ storyTitle(story, names) }}</span
              ><small>{{ story.contacts }} 次觸球</small></template
            >
            <span v-else>{{ title }}</span>
          </div>
          <button
            type="button"
            class="preview-mode"
            data-own-enter
            aria-controls="director-options"
            :aria-expanded="settings"
            @click="settings = !settings"
          >
            <span
              >畫面 <strong>{{ active.name }}</strong></span
            >
            <span
              >重播 <strong>{{ second.label }}</strong></span
            >
            <ChevronDown :size="16" aria-hidden="true" />
          </button>
        </div>
        <div v-if="next.kind === 'rally'" class="preview-transport">
          <UiIconButton
            :label="paused ? '播放待播預覽' : '暫停待播預覽'"
            :disabled="!duration"
            @click="togglePreview"
          >
            <Play v-if="paused" :size="18" fill="currentColor" /><Pause
              v-else
              :size="18"
              fill="currentColor"
            />
          </UiIconButton>
          <ReplayTimeline
            :clock="clock"
            :duration="duration"
            :touches="[]"
            @seek="preview?.control({ action: 'seek', at: $event })"
          />
        </div>
        <p v-else>預覽中，按「{{ word }}」切換畫面</p>
      </div>
    </Teleport>
    <button v-if="compact" type="button" class="browse" data-own-enter @click="emit('browse')">
      <ListVideo :size="22" />選球
    </button>
    <!-- What it is and the button for it share one row; on a phone the button stands beside the list. -->
    <div class="next__go">
      <template v-if="story && !compact">
        <p class="next__score" :class="story.side">
          <b>{{ story.home }}</b
          ><b>{{ story.away }}</b>
        </p>
        <div class="next__what">
          <strong>{{ storyTitle(story, names) }}</strong>
          <span v-if="story.player"
            ><b>{{ story.player.jersey }}</b
            >{{ story.player.name }}</span
          >
          <span v-else>{{ story.contacts }} 次觸球</span>
        </div>
      </template>
      <button
        v-if="!compact || selected"
        type="button"
        class="next__take"
        :class="{ again }"
        :disabled="button.off"
        @click="emit('take')"
      >
        {{ button.title }}<small v-if="button.note">{{ button.note }}</small>
        <i
          v-if="clip.state === 'loading' || waiting"
          :style="{ transform: `scaleX(${Math.max(0.02, clip.progress)})` }"
        />
      </button>
    </div>
    <DirectorRunOrder
      v-if="!compact && (story || next.kind === 'reel' || next.kind === 'auto')"
      class="next__run"
      :match="match"
      :analytics="analytics"
      :desk="desk"
      :kind="next.kind === 'reel' || next.kind === 'auto' ? next.kind : 'rally'"
      :story="story"
      :live="live"
      :note="second?.note"
    />
    <div class="next__below">
      <div
        v-if="!compact || expanded"
        class="next__more"
        :class="{ cues: next.kind !== 'live', match: next.kind === 'live', air: already }"
        @pointerdown="press"
        @click="pressed"
        @pointerover="hover"
        @pointerleave="over = null"
      >
        <template v-if="scout">
          <UiTabs
            v-if="sets.length > 1"
            v-model="boardSet"
            as="filter"
            fill
            :options="everySet"
            aria-label="第幾局"
          />
          <div v-if="scout.kind !== 'attackers'" class="setters">
            <label v-if="setters.home.length"
              ><span>{{ teams?.home.name }} 舉球員</span
              ><UiSelect
                v-model="homeSetter"
                :options="setterOptions('home')"
                :aria-label="`${teams?.home.name} 的舉球員`"
            /></label>
            <label v-if="setters.away.length"
              ><span>{{ teams?.away.name }} 舉球員</span
              ><UiSelect
                v-model="awaySetter"
                :options="setterOptions('away')"
                :aria-label="`${teams?.away.name} 的舉球員`"
            /></label>
          </div>
          <p v-if="nothing" role="status">{{ nothing }}</p>
          <div v-if="featured.length" class="featured">
            <span>球員特寫</span>
            <UiButton
              v-for="player in featured"
              :key="player.id"
              variant="secondary"
              @click="choose({ kind: 'player', rosterEntryId: player.id })"
              >{{ player.label }}</UiButton
            >
          </div>
        </template>
        <template v-else-if="next.kind === 'live' && !live">
          <UiSelect
            v-model="from"
            :options="rallies"
            placeholder="接著播"
            aria-label="從哪一球開始"
          />
          <UiTabs
            v-model="matchEnd"
            as="filter"
            fill
            :options="[
              { value: 'loop', label: '播完重來' },
              { value: 'stop', label: '播完看比分' },
            ]"
            aria-label="整場播完後"
          />
        </template>
        <UiTabs
          v-else-if="next.kind === 'flow' && sets.length > 1"
          v-model="set"
          as="filter"
          fill
          :options="sets"
          aria-label="第幾局"
        />
        <template v-else-if="zones">
          <UiTabs v-model="zoneSide" as="filter" fill :options="sides" aria-label="哪一隊" />
          <UiTabs v-model="zoneShow" as="filter" fill :options="SHOWS" aria-label="看什麼" />
          <p v-if="few">{{ few }}</p>
          <UiTabs
            v-model="zoneCut"
            as="filter"
            fill
            :options="[
              { value: 'nine', label: '九格' },
              { value: 'fine', label: '細格' },
            ]"
            aria-label="格子大小"
          />
        </template>
        <template v-else-if="speeds">
          <UiTabs
            v-model="speedShow"
            as="filter"
            fill
            :options="[
              { value: 'both', label: '發球和殺球' },
              { value: 'serve', label: '發球' },
              { value: 'spike', label: '殺球' },
            ]"
            aria-label="看哪一種"
          />
          <UiTabs
            v-if="sets.length > 1"
            v-model="boardSet"
            as="filter"
            fill
            :options="everySet"
            aria-label="第幾局"
          />
        </template>
        <UiTabs
          v-else-if="next.kind === 'leaders' && sets.length > 1"
          v-model="boardSet"
          as="filter"
          fill
          :options="everySet"
          aria-label="第幾局"
        />
        <template v-else-if="routes">
          <UiTabs
            v-model="routeSide"
            as="filter"
            fill
            :options="[{ value: 'both', label: '兩隊' }, ...sides]"
            aria-label="哪一隊"
          />
          <UiTabs v-model="routeShow" as="filter" fill :options="ROUTES" aria-label="看哪些球" />
        </template>
        <DirectorScore
          v-if="['sets', 'auto', 'card'].includes(next.kind)"
          :match="match"
          :desk="desk"
        />
        <small v-if="overWord" class="next__word">{{ overWord }}</small>
      </div>
      <slot name="look" :folded="ownSettings" />
    </div>
  </section>
</template>

<style scoped>
.setters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
}
.setters label {
  min-width: 0;
  display: grid;
  gap: 4px;
}
.setters span {
  overflow: hidden;
  color: var(--text-2);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.next {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  /* In a low, wide window what is next must not become larger than what is on air. */
  max-width: max(calc(var(--air) * 0.66), var(--settings, 0px));
}
.next > * {
  flex: none;
}
/* Whatever stands under the preview scrolls in its own place and never moves the monitors. */
.next > .next__below {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  margin-top: 8px;
  padding: 0 0 var(--s2);
}
.next__below > * {
  flex: none;
}
.next header {
  height: 34px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--text-md);
}
.next header b {
  flex: none;
  padding: 2px 10px;
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-sm);
}
.next header span {
  min-width: 0;
  overflow: hidden;
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.next__picture {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  outline: 2px solid var(--next);
  background: #000;
  contain: strict;
}
.next__go {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.compact .next__go {
  display: contents;
}
.next__run {
  margin-top: 10px;
}
.next__score {
  display: grid;
  grid-template-columns: repeat(2, 34px);
  flex: none;
  gap: 2px;
  margin: 0;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}
.next__score b {
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  background: var(--surface-2);
  color: var(--text-2);
}
.next__score.home b:first-child {
  background: var(--home);
  color: var(--home-ink, #fff);
}
.next__score.away b:last-child {
  background: var(--away);
  color: var(--away-ink, #fff);
}
.next__what {
  min-width: 0;
  display: grid;
  flex: 1;
  line-height: 1.35;
}
.next__what > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.next__what span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.next__what span b {
  margin-right: 6px;
  color: var(--text);
  font-family: var(--figures);
}
.next__take {
  position: relative;
  flex: 1;
  min-width: 104px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s3);
  overflow: hidden;
  padding: 0 var(--s4);
  border: 0;
  border-radius: var(--r1);
  background: var(--onair);
  color: #fff;
  font: inherit;
  font-size: var(--text-lg);
  font-weight: var(--weight-figure);
  white-space: nowrap;
  cursor: pointer;
  transition: transform var(--t-press) ease-out;
}
.next__what + .next__take {
  flex: none;
}
.next__take:active:not(:disabled) {
  transform: translateY(1px);
}
.next__take small {
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
}
.next__take.again {
  background: var(--fill);
  color: var(--on-fill);
}
.next__take:disabled {
  background: var(--surface-2);
  color: var(--text-2);
  cursor: default;
}
.next__take i {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 4px;
  background: #ffffffb3;
  transform-origin: 0 50%;
}
.next__more {
  display: grid;
  gap: var(--s2);
}
.next__more.match {
  grid-template-columns: minmax(0, 1fr) auto;
}
.next__more.match > :only-child {
  grid-column: 1 / -1;
}
.next__more:empty {
  display: none;
}
.next__more :deep(.ui-tabs__trigger) {
  min-height: 28px;
  font-size: var(--text-sm);
}
.next__more :deep(.ui-tabs__trigger span) {
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The same two colours as everywhere: what is chosen is next, or on air. */
.next__more.cues :deep(.ui-tabs__trigger[data-state='active']) {
  box-shadow: inset 0 -2px var(--next);
}
.next__more.cues.air :deep(.ui-tabs__trigger[data-state='active']) {
  box-shadow: inset 0 -2px var(--onair);
}
.next__word {
  color: var(--text-2);
  font-size: var(--text-xs);
}
.next__more p {
  margin: 0;
  color: var(--warn);
  font-size: var(--text-sm);
}
.next.compact .next__below {
  display: contents;
}
.next.compact {
  display: grid;
  grid-template-rows: auto;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  width: 100%;
  max-width: none;
  gap: 12px;
}
.browse,
.compact .next__take {
  grid-row: 1;
  min-height: 58px;
  height: auto;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
  margin: 0;
  gap: 0 8px;
  border: 0;
  padding: 8px;
  border-radius: 15px;
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  font-size: 18px;
  cursor: pointer;
}
.browse:only-of-type,
.compact .next__take:not(:disabled) {
  background: var(--next);
  color: var(--ink);
}
.compact .next__take:disabled {
  color: var(--text-2);
}
.compact:has(.next__more:not(:empty)) > .browse,
.compact:has(.next__more:not(:empty)) > .next__take {
  grid-row: 2;
}
.compact .next__more {
  min-width: 0;
  grid-column: 1 / span 2;
  grid-row: 1;
  margin: 0;
}
.compact .next__more :deep(.ui-tabs__trigger) {
  min-height: 44px;
}
.next__picture.mobile {
  margin: 0 auto;
  outline: none;
  border-radius: 12px;
  width: var(--monitor-width);
}
.preview-film {
  position: absolute;
  top: 0;
  left: 0;
  width: 1920px;
  height: 1080px;
  transform-origin: top left;
  opacity: 0;
  transition: opacity var(--t-base) ease-out;
}
.preview-film.ready {
  opacity: 1;
}
.preview-changes {
  position: absolute;
  z-index: 1;
  right: 8px;
  bottom: 8px;
  left: 8px;
}
/* A switch is under the mouse: only its result is on this picture. */
.next__picture::after {
  position: absolute;
  z-index: 2;
  inset: 0;
  box-shadow: inset 0 0 0 3px var(--next);
  content: '';
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--t-base) var(--ease-out);
}
.next__picture.alone::after {
  opacity: 1;
}
.preview-solo {
  position: absolute;
  z-index: 3;
  bottom: 10px;
  left: 50%;
  padding: 3px 12px;
  border-radius: var(--r-round);
  background: var(--next);
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
.solo-enter-active,
.solo-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.solo-enter-from,
.solo-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
.preview-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: white;
}
.preview-controls {
  min-height: calc(134px + var(--transport-gap));
  gap: var(--transport-gap);
  display: grid;
  align-content: center;
  color: var(--text-2);
  font-size: 14px;
}
.preview-controls p {
  text-align: center;
  margin: 0;
}
.preview-summary,
.preview-transport {
  display: flex;
  align-items: center;
  gap: 12px;
}
.preview-mode {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 36px;
  margin-top: 6px;
  gap: 10px;
  padding: 0 4px;
  border-radius: 8px;
  border: 0;
  background: var(--surface-2);
  font: inherit;
  font-size: var(--text-sm);
  line-height: 1.3;
  color: var(--text-2);
  cursor: pointer;
}
.preview-mode strong {
  color: var(--text);
}
.preview-mode svg {
  flex: none;
}
.preview-mode:hover,
.preview-mode[aria-expanded='true'] {
  background: var(--surface-3, var(--line));
}
.preview-mode[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.preview-controls .preview-info {
  min-width: 0;
}
.preview-controls .preview-mode {
  min-height: 40px;
  margin-top: 0;
  font-size: 14px;
  background: transparent;
  gap: 12px;
}
.preview-summary {
  height: 20px;
  overflow: hidden;
  white-space: nowrap;
}
.preview-summary b {
  color: var(--next);
  font-variant-numeric: tabular-nums;
}
.preview-summary span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text);
}
.preview-transport :deep(.replay-timeline) {
  flex: 1;
  padding: 0 4px 0 0;
}
.preview-transport :deep(.replay-timeline__track) {
  height: 44px;
}
.preview-transport :deep(.ui-button) {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--fill);
  color: var(--on-fill);
}
@media (orientation: landscape) and (max-height: 560px) and (min-width: 568px) {
  .preview-controls {
    min-height: 0;
    position: absolute;
    right: var(--side);
    top: 50%;
    width: clamp(276px, 38vw, 364px);
    transform: translateY(-50%);
  }
}
.featured {
  display: flex;
  align-items: center;
  gap: var(--s2);
  color: var(--text-2);
  font-size: var(--text-sm);
  flex-wrap: wrap;
}
.featured :deep(button) {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--text-sm);
}
/* Upright: only the line of time under the picture, and the button across the whole width. */
@media (orientation: portrait) {
  .compact .browse,
  .preview-info {
    display: none;
  }
  .next__picture.mobile {
    border-radius: 0;
  }
  .preview-controls {
    min-height: 52px;
    padding: 0 var(--s2) 0 var(--s1);
  }
  .preview-transport {
    gap: 0;
  }
  .preview-transport :deep(.ui-button) {
    width: 44px;
    height: 44px;
  }
  .preview-transport :deep(.replay-timeline) {
    padding-left: var(--s2);
  }
  .compact .next__take {
    width: calc(100% - 2 * var(--s3));
    min-height: 46px;
    margin: 0 var(--s3) var(--s2);
    border-radius: var(--r3);
  }
  .compact .next__more:not(:empty) {
    padding: 0 var(--s3) var(--s2);
  }
}
</style>
