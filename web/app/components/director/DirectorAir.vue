<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import {
  MonitorUp,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-vue-next'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/director/useDirectorStatus'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  STAGE_JUMP,
  DEFAULT_CUE,
  STAGE_LEAN,
  STAGE_PREVIEW_HIDDEN,
  type StageCue,
  type StagePlayback,
  type StageScene,
  type StageTransport,
} from '~/lib/stage/stageLink'
import { createStageFollower } from '~/utils/stage/stageFollower'
import { createReplayClock } from '~/utils/replay/replayClock'
import { replayTouches } from '~/utils/replay/replayTouches'
import { programmeText } from '~/utils/director/programme'
import { withShownScore } from '~/utils/stage/shownScore'
import { doneText, rallyAfter } from '~/utils/stage/stageAfter'
import type StageProgram from '~/components/stage/StageProgram.vue'

/**
 * What the audience sees, and everything that acts on it at once: again, stop, move, speed. While
 * no big screen is open it is a rehearsal that behaves in the same way.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  compact?: boolean
  monitor?: 'air' | 'next'
  nextTitle?: string
  desk: DirectorDesk
  status: DirectorStatusState
  asked: boolean
  canOpen: boolean
  title: string
  /** A live source is on, not the match played back. */
  live: boolean
}>()
const emit = defineEmits<{ open: []; preview: [value: 'air' | 'next']; browse: [] }>()
const { link, next, air, done, transport, control, choose, take, setPlayback } = props.desk
const { health } = props.status
const colors = computed(() => kitsOf(props.match.id, link.cue.value.colors))

/** A replay ends without a new cue, so the time belongs to the name of the scene. */
const mirrorCue = computed<StageCue>(() => {
  const { scorebug, corner, playback, reel } = link.cue.value as StageCue
  const now = link.air.value
  const id = `${now.sceneId}:${now.at}:${now.scene.kind}`
  return {
    ...DEFAULT_CUE,
    scorebug,
    corner,
    colors: colors.value,
    playback,
    reel,
    id,
    sceneId: id,
    scene: now.scene as StageScene,
  }
})
const ownCue = computed(() => ({ ...(link.cue.value as StageCue), colors: colors.value }))

/* The rehearsal is asked for its place as often as the big screen tells its own. */
const rehearsal = useTemplateRef<InstanceType<typeof StageProgram>>('rehearsal')
watch(rehearsal, value => (props.desk.rehearsal.value = value ?? null))
function rehearse(scene: StageScene, ended: StageScene | null) {
  props.desk.rehearsed.value = scene
  props.desk.rehearsedDone.value = ended
}
const TRANSPORT_MS = 200
useIntervalFn(() => {
  props.desk.rehearsedTransport.value = rehearsal.value?.transport() ?? null
}, TRANSPORT_MS)

const now = computed<StageTransport | null>(() => transport.value as StageTransport | null)
/*
 * A covered or minimized window is slowed down by the browser, and its copies with it. The desk then
 * plays the same scene by itself: the clips are on this computer already, so the line is not used
 * twice. Only a live picture has to come a second time, for as long as the window is covered.
 */
const covered = computed(() => link.connected.value && Boolean(health.value?.hidden))
const followCue = computed<StageCue>(() => ({
  ...mirrorCue.value,
  start:
    now.value?.kind === 'match' && now.value.rallyId
      ? { rallyId: now.value.rallyId, id: now.value.rallyId }
      : null,
}))
const follower = useTemplateRef<InstanceType<typeof StageProgram>>('follower')
const monitorSync = createStageFollower()
watch([follower, () => followCue.value.sceneId], monitorSync.reset, { flush: 'sync' })
watch(now, value => {
  if (!value || !follower.value) return monitorSync.reset()
  monitorSync.follow(follower.value, value)
})
function seek(at: number) {
  control({ action: 'seek', at })
  // A deliberate scrub is also valid during a close-up. No media crosses the link.
  const own = follower.value?.transport()
  if (
    own &&
    own.kind === now.value?.kind &&
    own.rallyId === now.value.rallyId &&
    own.part === now.value.part
  )
    follower.value?.control({ action: 'seek', at })
}
const plays = computed(() => ['rally', 'reel', 'match'].includes(now.value?.kind ?? ''))
/** An old big screen cannot be controlled; it has to be loaded again. */
const old = computed(
  () => link.connected.value && !now.value && Boolean(health.value) && !health.value!.hidden,
)
const stopped = computed(() => Boolean(now.value?.paused || now.value?.ended))
const clock = createReplayClock()
const FPS = 60
watch(now, value => {
  clock.seconds.value = value?.at ?? 0
  clock.frame.value = Math.round((value?.at ?? 0) * FPS)
})
/** Reels have their own cut, so their line has no hits. */
const rallyId = computed(() => (now.value?.kind === 'reel' ? null : (now.value?.rallyId ?? null)))
const { replay } = useRallyReplay(rallyId)
const touches = computed(() =>
  replayTouches(replay.value).map(touch => ({ ...touch, frame: Math.round(touch.seconds * FPS) })),
)

const RATES = [
  { value: '1', label: '1×' },
  { value: '0.5', label: '0.5×' },
  { value: '0.25', label: '0.25×' },
]
const rate = computed({
  get: () => String(link.cue.value.playback.rate),
  set: value => setPlayback({ rate: Number(value) as StagePlayback['rate'] }),
})
/* It has ended and the big screen went on by itself: what the director may want now. */
const following = computed(() => done.value && rallyAfter(props.match, done.value))
const isOn = (kind: StageScene['kind']) => air.value?.kind === kind
/** Also chosen, so that the list on the left goes along. */
function play(scene: StageScene) {
  choose(scene)
  take(scene)
}
const shownMatch = computed(() => withShownScore(props.match, link.cue.value.score))
/** The live match by itself, or the programme that runs a rally behind it. */
const PROGRAMMES = [
  { value: 'auto', label: '自動導播' },
  { value: 'live', label: '純直播' },
]
const runs = computed({
  get: () => (link.cue.value.automatic ? 'auto' : 'live'),
  set: value => take({ kind: value as 'auto' | 'live' }),
})
/** While something plays this place belongs to its line of time. */
const choosesProgramme = computed(
  () => link.cue.value.automatic || (props.live && link.cue.value.scene.kind === 'live'),
)
const programme = computed(() => programmeText(props.match, air.value, link.cue.value.automatic))
const settings = defineModel<boolean>('settings', { required: true })
// What stands on a board can be asked for: a press shows the rally or the player behind it.
provide(STAGE_JUMP, scene => take(scene))
const paired = computed(() => link.remote.status.value === 'paired')
const showMonitor = computed(() => !props.compact || props.monitor === 'air')
const queued = computed(() => !!props.compact && props.monitor === 'next')
// The queued preview is teleported here from a sibling and keeps its own scope.
provide(STAGE_PREVIEW_HIDDEN, queued)
provide(
  STAGE_LEAN,
  computed(() => !!props.compact),
)
// Remote pairing carries controls only. The preview reads the same clip locally.
// Keep the local player warm behind the queued preview, including its paused position.
// The phone's queued rally already streams from the same URL. A second preparation
// would compete with that stream and can block the follower from switching on take.
const prepare = computed(() => (props.compact && next.value.kind === 'rally' ? null : next.value))
const followingStage = computed(
  () => (showMonitor.value || queued.value) && (covered.value || paired.value),
)
function cycleRate() {
  const value = rate.value
  rate.value = value === '1' ? '0.5' : value === '0.5' ? '0.25' : '1'
}
</script>

<template>
  <section class="air" :class="{ on: link.connected.value, compact }" aria-label="播出中">
    <div v-if="compact" class="monitor-tabs" role="group" aria-label="預覽畫面" data-own-enter>
      <button type="button" :aria-pressed="!queued" @click="emit('preview', 'air')">
        <small>{{ link.connected.value ? '播出中' : asked ? '預演' : '連線中' }}</small>
        <strong>{{ title || '目前畫面' }}</strong>
      </button>
      <button
        type="button"
        class="queued"
        :aria-pressed="queued"
        @click="nextTitle ? emit('preview', 'next') : emit('browse')"
      >
        <small>待播</small><strong>{{ nextTitle || '尚未選球' }}</strong>
      </button>
    </div>
    <header v-else>
      <b>{{ link.connected.value ? '播出中' : asked ? '預演' : '連線中' }}</b>
      <span>{{ title }}</span>
      <em
        v-if="covered && !compact"
        title="大螢幕視窗被蓋住或縮小了，觀眾看到的可能會卡。這裡由導播台自己播，不受影響。"
        >大螢幕視窗被蓋住了</em
      >
      <UiButton
        v-if="asked && !link.connected.value && canOpen"
        size="sm"
        class="air__open"
        @click="emit('open')"
        ><MonitorUp :size="15" aria-hidden="true" />開啟大螢幕</UiButton
      >
    </header>
    <div id="director-next-slot" v-show="queued"></div>
    <div class="air__screen" :class="{ held: stopped }">
      <div class="air__picture" :class="{ collapsed: !showMonitor }" :inert="!showMonitor">
        <StageProgram
          v-if="followingStage"
          ref="follower"
          :follower="paired"
          :match="shownMatch"
          :analytics="analytics"
          :cue="followCue"
          :prepare="prepare"
          :layers="link.layers.value"
        />
        <StageProgram
          v-else-if="link.connected.value && showMonitor"
          :match="shownMatch"
          :analytics="analytics"
          :cue="mirrorCue"
          :picture="link.picture.value"
          :delay-s="health?.liveDelayS"
          mirror
        />
        <StageProgram
          v-else-if="asked && !link.connected.value"
          ref="rehearsal"
          :match="shownMatch"
          :analytics="analytics"
          :cue="ownCue"
          :prepare="prepare"
          :layers="link.layers.value"
          @scene="rehearse"
        />
      </div>
      <!-- On the picture, as in every player: they show under the mouse, by key and while it is held. -->
      <div v-if="!compact && plays && now" class="air__over">
        <UiIconButton
          class="over__play"
          :label="stopped ? '播放' : '暫停'"
          aria-keyshortcuts="Space"
          @click="control({ action: 'toggle' })"
          ><Play v-if="stopped" :size="22" fill="currentColor" /><Pause
            v-else
            :size="22"
            fill="currentColor"
        /></UiIconButton>
        <UiIconButton label="從頭播" aria-keyshortcuts="r" @click="control({ action: 'restart' })"
          ><RotateCcw :size="18"
        /></UiIconButton>
        <template v-if="now.parts > 1">
          <UiIconButton label="前一段" @click="control({ action: 'previous' })"
            ><SkipBack :size="18"
          /></UiIconButton>
          <span class="air__part">{{ now.part + 1 }} / {{ now.parts }}</span>
          <UiIconButton label="後一段" @click="control({ action: 'next' })"
            ><SkipForward :size="18"
          /></UiIconButton>
        </template>
        <UiTabs
          v-if="now.kind === 'rally' || now.kind === 'match'"
          v-model="rate"
          class="over__rate"
          as="filter"
          :options="RATES"
          aria-label="速度"
        />
      </div>
    </div>
    <div v-if="!queued && (old || done || (plays && now))" class="air__line">
      <p v-if="old">
        大螢幕還是舊版，重新載入才能控制播放。<UiButton variant="secondary" @click="emit('open')"
          >重新載入大螢幕</UiButton
        >
      </p>
      <p v-else-if="done" class="air__done" role="status">
        <b>{{ doneText(done) }}</b>
        <UiButton v-if="following" @click="play(following)">下一球</UiButton>
        <UiButton variant="secondary" @click="take(done)">再播一次</UiButton>
        <UiButton v-if="!isOn('sets')" variant="secondary" @click="take({ kind: 'sets' })"
          >比分</UiButton
        >
        <UiButton v-if="live && !isOn('live')" variant="secondary" @click="take({ kind: 'live' })"
          >回直播</UiButton
        >
      </p>
      <ReplayTimeline
        v-else-if="plays && now"
        :clock="clock"
        :duration="now.duration"
        :touches="touches"
        @seek="seek"
        @pick="seek(Math.max(0, $event.seconds - 1))"
      />
    </div>
    <div v-if="!queued && !(plays && now) && !done && choosesProgramme" class="air__runs">
      <UiTabs v-model="runs" as="filter" :options="PROGRAMMES" aria-label="直播怎麼播" />
      <p role="status">{{ programme }}</p>
    </div>
    <div v-if="compact" v-show="!queued" class="air__bar" data-own-enter>
      <UiButton
        v-if="plays && (!now || now.parts < 2)"
        variant="secondary"
        class="air__again"
        aria-label="從頭播"
        title="從頭播"
        @click="control({ action: 'restart' })"
        ><RotateCcw :size="17"
      /></UiButton>
      <UiIconButton
        v-if="plays"
        class="air__play"
        :label="stopped ? '播放' : '暫停'"
        @click="control({ action: 'toggle' })"
        ><Play v-if="stopped" :size="19" fill="currentColor" /><Pause
          v-else
          :size="19"
          fill="currentColor"
      /></UiIconButton>
      <template v-if="now && now.parts > 1">
        <UiIconButton class="air__previous" label="前一段" @click="control({ action: 'previous' })"
          ><SkipBack :size="18"
        /></UiIconButton>
        <UiIconButton class="air__next" label="後一段" @click="control({ action: 'next' })"
          ><SkipForward :size="18"
        /></UiIconButton>
      </template>
      <button
        v-if="now?.kind === 'rally' || now?.kind === 'match'"
        class="rate"
        type="button"
        :aria-label="'播放速度 ' + rate + ' 倍'"
        @click="cycleRate"
      >
        {{ rate }}×
      </button>
      <button
        v-if="compact"
        class="layers-toggle"
        type="button"
        aria-label="畫面設定"
        aria-controls="director-options"
        :aria-expanded="settings"
        @click="settings = !settings"
      >
        <SlidersHorizontal :size="17" aria-hidden="true" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.air__runs {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) 0;
}
.air__runs p {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--text-2);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.air {
  --tally: var(--line-2);
  min-width: 0;
}
.layers-toggle {
  display: inline-flex;
  align-items: center;
  flex: none;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  color: var(--text);
  cursor: pointer;
}
.layers-toggle[aria-expanded='true'] {
  background: var(--fill);
  color: var(--on-fill);
}
.compact .layers-toggle {
  min-height: 44px;
  justify-content: center;
  min-width: 44px;
}
.air.on {
  --tally: var(--onair);
}
.air header {
  height: 34px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--text-md);
}
.air header b {
  flex: none;
  padding: 2px 10px;
  background: var(--tally);
  color: #fff;
  font-size: var(--text-sm);
}
.air header span {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.air header em {
  flex: none;
  color: var(--warn);
  font-size: var(--text-sm);
  font-style: normal;
}
.air__open {
  height: 26px;
  min-height: 26px;
  margin-bottom: 6px;
  padding: 0 11px;
  font-size: var(--text-sm);
}
.air__picture {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  outline: 2px solid var(--tally);
  background: #000;
  contain: strict;
}
.air__line {
  height: 60px;
  display: grid;
  align-items: center;
}
.air__line :deep(.replay-timeline) {
  padding: 0;
}
.air__line p {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.air__line .air__done {
  justify-content: flex-start;
}
.air__done b {
  margin-right: auto;
  color: var(--text);
}
.air__bar {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.air__bar > * {
  flex: none;
}
.air__part {
  white-space: nowrap;
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.air__screen {
  position: relative;
}
.compact .air__screen {
  display: contents;
}
.air__over {
  position: absolute;
  z-index: 2;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 44px 10px 8px;
  background: linear-gradient(transparent, #000000d1);
  color: #fff;
  opacity: 0;
  transform: translateY(6px);
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
/* The gradient lets the mouse through to the picture; only the buttons take it. */
.air__over,
.air__over > span {
  pointer-events: none;
}
:is(.air__screen:hover, .air__screen:focus-within, .held) > .air__over {
  opacity: 1;
  transform: none;
}
:is(.air__screen:hover, .air__screen:focus-within, .held) > .air__over > :not(span) {
  pointer-events: auto;
}
@media (hover: none) {
  .air__over {
    opacity: 1;
    transform: none;
  }
  .air__over > :not(span) {
    pointer-events: auto;
  }
}
.air__over :deep(.ui-button) {
  color: #fff;
}
.air__over :deep(.ui-button:hover) {
  background: #ffffff2b;
}
.air__over .over__rate {
  margin-left: auto;
}
.over__rate :deep(.ui-tabs__trigger) {
  min-height: 32px;
  padding: 0 11px;
  font-size: var(--text-sm);
}
.compact.air {
  padding: 0;
  background: none;
  border: 0;
}
.monitor-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 4px;
  border-radius: 16px;
  background: var(--surface);
  margin-bottom: 16px;
}
.monitor-tabs button {
  display: grid;
  align-content: center;
  gap: 3px;
  min-height: 64px;
  padding: 6px 12px;
  font: inherit;
  text-align: left;
  background: none;
  color: var(--text-2);
  border: 0;
  border-radius: 12px;
  cursor: pointer;
}
.monitor-tabs small {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.monitor-tabs small::before {
  content: '';
  width: 7px;
  height: 7px;
  background: currentColor;
  border-radius: 50%;
}
.on .monitor-tabs button:first-child small::before {
  background: var(--onair);
}
.monitor-tabs .queued small {
  color: var(--next);
}
.monitor-tabs strong {
  font-size: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.monitor-tabs button[aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-3);
}
.monitor-tabs .queued[aria-pressed='true'] {
  background: color-mix(in srgb, var(--next) 18%, var(--surface));
}
.compact .air__picture {
  margin: auto;
  border-radius: 12px;
  width: var(--monitor-width);
  outline: none;
}
.air__picture.collapsed {
  position: absolute;
  width: 2px;
  height: 1px;
  visibility: hidden;
  pointer-events: none;
}
.compact .air__line {
  height: auto;
  min-height: 64px;
  grid-template-columns: minmax(0, 1fr);
  padding: 6px 4px;
}
.compact .air__line p {
  flex-wrap: wrap;
  gap: 6px;
}
.compact .air__done b {
  flex-basis: 100%;
}
.compact .air__bar {
  margin-top: var(--transport-gap);
  display: grid;
  grid-template-columns: 1fr 1fr auto 1fr 1fr;
  align-items: center;
  justify-items: center;
  gap: 4px;
}
.compact .air__bar > * {
  grid-row: 1;
}
.compact .air__bar :deep(.ui-button),
.rate {
  min-width: 46px;
  min-height: 48px;
  padding: 0;
  border-radius: 50%;
}
.compact .air__bar :deep(.air__play) {
  grid-column: 3;
  width: 62px;
  height: 62px;
  background: var(--fill);
  color: var(--on-fill);
}
.compact .air__bar :deep(.air__previous),
.compact .air__bar :deep(.air__again) {
  grid-column: 2;
  background: none;
}
.compact .air__bar :deep(.air__next) {
  grid-column: 4;
}
.compact .air__bar .layers-toggle {
  grid-column: 5;
}
.compact .air__bar :deep(svg) {
  width: 22px;
  height: 22px;
}
.rate {
  grid-column: 1;
  color: var(--text);
  font: inherit;
  font-size: 16px;
  background: none;
  border: 0;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 360px) {
  .monitor-tabs button {
    padding-inline: 8px;
  }
  .monitor-tabs strong {
    font-size: 14px;
  }
}
@media (max-height: 650px) {
  .monitor-tabs {
    margin-bottom: 10px;
  }
  .monitor-tabs button {
    min-height: 54px;
  }
  .compact .air__bar :deep(.air__play) {
    width: 54px;
    height: 54px;
  }
}
@media (orientation: landscape) and (max-height: 560px) and (min-width: 568px) {
  .compact .air__picture,
  #director-next-slot {
    grid-column: 1;
    grid-row: 1/5;
  }
  .monitor-tabs {
    grid-column: 2;
    margin: 0;
  }
  .compact .air__line,
  .compact .air__bar {
    grid-column: 2;
  }
  .compact .air__line {
    padding-block: 0;
    min-height: 44px;
  }
}
/* Upright: play, the line of time and the speed are one line right under the picture. */
@media (orientation: portrait) {
  .compact.air {
    display: grid;
    grid-template-columns: auto auto auto minmax(0, 1fr) auto;
    align-items: center;
  }
  .compact .monitor-tabs,
  .compact > #director-next-slot,
  .compact .air__picture {
    grid-column: 1 / -1;
  }
  .compact .monitor-tabs {
    gap: 0;
    margin: 0;
    padding: 0;
    border-radius: 0;
    background: none;
  }
  .compact .monitor-tabs button {
    min-height: 40px;
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: 0 var(--s3);
    border-radius: 0;
    background: none;
    box-shadow: inset 0 -2px 0 transparent;
  }
  .compact .monitor-tabs button[aria-pressed='true'] {
    box-shadow: inset 0 -2px 0 currentColor;
  }
  .compact .monitor-tabs .queued[aria-pressed='true'] {
    box-shadow: inset 0 -2px 0 var(--next);
  }
  .compact .monitor-tabs small {
    flex: none;
  }
  .compact .monitor-tabs strong {
    min-width: 0;
    font-size: var(--text-md);
  }
  .compact .air__picture {
    border-radius: 0;
  }
  .compact .air__line {
    min-height: 52px;
    grid-row: 4;
    grid-column: 4;
    padding: 0;
  }
  .compact .air__line:has(p) {
    grid-column: 1 / -1;
    padding: var(--s2) var(--s3);
  }
  .compact .air__bar {
    display: contents;
  }
  .compact .air__bar > *,
  .compact .air__bar :deep(.ui-button),
  .rate {
    min-width: 44px;
    min-height: 44px;
    grid-row: 4;
  }
  .compact .air__bar :deep(.air__play) {
    width: 44px;
    height: 44px;
    grid-column: 2;
    margin: 0 var(--s1);
  }
  .rate {
    grid-column: 5;
    margin-right: var(--s1);
    font-size: var(--text-md);
  }
  .compact .air__bar :deep(.air__again),
  .compact .air__bar .layers-toggle {
    display: none;
  }
  .compact .air__bar :deep(.air__previous) {
    grid-column: 1;
  }
  .compact .air__bar :deep(.air__next) {
    grid-column: 3;
  }
  .compact .air__bar :deep(:is(.air__previous, .air__next)) {
    min-width: 36px;
    width: 36px;
  }
  /* How long it still runs is enough where the buttons need the room. */
  .compact .air__line :deep(.replay-timeline) {
    grid-template-columns: minmax(0, 1fr) 32px;
    padding: 0 0 0 var(--s2);
  }
  .compact .air__line :deep(.replay-timeline time:first-child) {
    display: none;
  }
}
</style>
