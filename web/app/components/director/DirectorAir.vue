<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-vue-next'
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/useDirectorStatus'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import {
  DEFAULT_CUE,
  type StageAfter,
  type StageCue,
  type StagePlayback,
  type StageScene,
  type StageTransport,
} from '~/lib/stageLink'
import { createReplayClock } from '~/utils/replayClock'
import { replayTouches } from '~/utils/replayTouches'
import { afterChoices, afterFor, doneText, rallyAfter } from '~/utils/stageAfter'
import type StageProgram from '~/components/stage/StageProgram.vue'

/**
 * What the audience sees, and everything that acts on it at once: again, stop, move, speed. While
 * no big screen is open it is a rehearsal that behaves in the same way.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  compact?: boolean
  expanded?: boolean
  desk: DirectorDesk
  status: DirectorStatusState
  asked: boolean
  canOpen: boolean
  title: string
  /** A live source is on, not the match played back. */
  live: boolean
}>()
const emit = defineEmits<{ open: []; preview: [] }>()
const {
  link,
  next,
  air,
  done,
  transport,
  control,
  choose,
  take,
  setPlayback,
  setCorner,
  setAutoReplay,
} = props.desk
const { health } = props.status
const colors = computed(() => kitsOf(props.match.id, link.cue.value.colors))

/** A replay ends without a new cue, so the time belongs to the name of the scene. */
const mirrorCue = computed<StageCue>(() => {
  const { scorebug, corner, playback } = link.cue.value as StageCue
  const now = link.air.value
  const id = `${now.sceneId}:${now.at}:${now.scene.kind}`
  return {
    ...DEFAULT_CUE,
    scorebug,
    corner,
    colors: colors.value,
    playback,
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
  autoReplay: false,
  start:
    now.value?.kind === 'match' && now.value.rallyId
      ? { rallyId: now.value.rallyId, id: now.value.rallyId }
      : null,
}))
const follower = useTemplateRef<InstanceType<typeof StageProgram>>('follower')
const DRIFT_S = 0.8
watch(now, (value, before) => {
  const own = follower.value?.transport()
  if (!own || !value || own.kind !== value.kind || own.rallyId !== value.rallyId) return
  if (own.paused !== value.paused && !value.ended) follower.value?.control({ action: 'toggle' })
  // A window that is covered may stand still; then its time says nothing.
  const moves = value.paused || (before && value.at !== before.at)
  if (moves && !value.ended && Math.abs(own.at - value.at) > DRIFT_S)
    follower.value?.control({ action: 'seek', at: value.at })
})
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
const kind = computed(() => (now.value?.kind === 'reel' ? 'reel' : 'rally'))
const choices = computed(() => afterChoices(kind.value, props.live))
const after = computed({
  get: () => afterFor(link.cue.value.playback.after, kind.value, props.live) as string,
  set: value => setPlayback({ after: value as StageAfter }),
})

/* It has ended and the big screen went on by itself: what the director may want now. */
const following = computed(() => done.value && rallyAfter(props.match, done.value))
const afterTitle = computed(() => choices.value.find(item => item.value === after.value)?.title)
const isOn = (kind: StageScene['kind']) => air.value?.kind === kind
/** Also chosen, so that the list on the left goes along. */
function play(scene: StageScene) {
  choose(scene)
  take(scene)
}
const CORNERS = [
  { value: 'left', label: '左上' },
  { value: 'right', label: '右上' },
  { value: 'off', label: '不顯示' },
]
const corner = computed({
  get: () => (link.cue.value.scorebug ? link.cue.value.corner : 'off') as string,
  set: value => setCorner(value as 'left' | 'right' | 'off'),
})
const more = ref(false)
const playSettings = ref(false)
const paired = computed(() => link.remote.status.value === 'paired')
const showMonitor = computed(() => !paired.value && (!props.compact || props.expanded))
function cycleRate() {
  const value = rate.value
  rate.value = value === '1' ? '0.5' : value === '0.5' ? '0.25' : '1'
}
</script>

<template>
  <section class="air" :class="{ on: link.connected.value, compact }" aria-label="播出中">
    <header>
      <b>{{
        link.connected.value ? '播出中' : asked ? (compact ? '本機預演' : '預演') : '連線中'
      }}</b>
      <span>{{ title }}</span>
      <em
        v-if="covered && !compact"
        title="大螢幕視窗被蓋住或縮小了，觀眾看到的可能會卡。這裡由導播台自己播，不受影響。"
        >大螢幕視窗被蓋住了</em
      >
      <UiButton v-if="asked && !link.connected.value && canOpen" @click="emit('open')"
        >開啟大螢幕</UiButton
      >
      <button
        v-if="compact && !paired"
        type="button"
        class="monitor"
        :aria-expanded="expanded"
        @click="emit('preview')"
      >
        {{ expanded ? '收合' : '看畫面' }}<ChevronUp v-if="expanded" :size="15" /><ChevronDown
          v-else
          :size="15"
        />
      </button>
    </header>
    <div
      v-if="!paired"
      class="air__picture"
      :class="{ collapsed: !showMonitor }"
      :inert="!showMonitor"
    >
      <StageProgram
        v-if="covered && showMonitor"
        ref="follower"
        :match="match"
        :analytics="analytics"
        :cue="followCue"
        :prepare="next"
        :layers="link.layers.value"
      />
      <StageProgram
        v-else-if="link.connected.value && showMonitor"
        :match="match"
        :analytics="analytics"
        :cue="mirrorCue"
        :picture="link.picture.value"
        :delay-s="health?.liveDelayS"
        mirror
      />
      <StageProgram
        v-else-if="asked && !link.connected.value"
        ref="rehearsal"
        :match="match"
        :analytics="analytics"
        :cue="ownCue"
        :prepare="next"
        :layers="link.layers.value"
        @scene="rehearse"
      />
    </div>
    <div v-if="!compact || old || done || plays" class="air__line">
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
        @seek="control({ action: 'seek', at: $event })"
        @pick="control({ action: 'seek', at: Math.max(0, $event.seconds - 1) })"
      />
      <p v-else>
        {{ now?.kind === 'live' ? '直播中，要回看就在左邊挑一球' : '這個畫面沒有播放中的影片' }}
      </p>
    </div>
    <div class="air__bar">
      <UiButton
        variant="secondary"
        class="air__again"
        :disabled="!plays"
        aria-label="從頭播"
        title="從頭播"
        aria-keyshortcuts="r"
        @click="control({ action: 'restart' })"
        ><RotateCcw :size="17" /><span>從頭播</span></UiButton
      >
      <UiIconButton
        :label="stopped ? '播放' : '暫停'"
        :disabled="!plays"
        aria-keyshortcuts="Space"
        @click="control({ action: 'toggle' })"
        ><Play v-if="stopped" :size="19" fill="currentColor" /><Pause
          v-else
          :size="19"
          fill="currentColor"
      /></UiIconButton>
      <template v-if="now && now.parts > 1">
        <UiIconButton label="前一段" @click="control({ action: 'previous' })"
          ><SkipBack :size="18"
        /></UiIconButton>
        <span v-if="!compact" class="air__part">{{ now.part + 1 }} / {{ now.parts }}</span>
        <UiIconButton label="後一段" @click="control({ action: 'next' })"
          ><SkipForward :size="18"
        /></UiIconButton>
      </template>
      <UiTabs
        v-if="!compact && (now?.kind === 'rally' || now?.kind === 'match')"
        v-model="rate"
        class="air__small"
        as="filter"
        :options="RATES"
        aria-label="速度"
      />
      <span class="air__space" />
      <button
        v-if="compact && (now?.kind === 'rally' || now?.kind === 'match')"
        class="rate"
        type="button"
        :aria-label="'播放速度 ' + rate + ' 倍'"
        @click="cycleRate"
      >
        {{ rate }}×
      </button>
      <UiPopover
        v-if="compact && (now?.kind === 'rally' || now?.kind === 'reel')"
        v-model:open="playSettings"
        aria-label="播完後"
        side="bottom"
        align="end"
      >
        <template #trigger><UiButton variant="ghost" aria-label="播完後">播完</UiButton></template>
        <UiTabs v-model="after" as="filter" :options="choices" aria-label="播完後" />
      </UiPopover>
      <div
        v-if="!compact && (now?.kind === 'rally' || now?.kind === 'reel')"
        class="air__after"
        :title="afterTitle"
      >
        <span>播完</span
        ><UiTabs
          v-model="after"
          class="air__small"
          as="filter"
          :options="choices"
          aria-label="播完後"
        />
      </div>
      <UiPopover v-model:open="more" side="bottom" align="end" aria-label="疊在畫面上的東西">
        <template #trigger
          ><UiIconButton label="疊在畫面上的東西"><SlidersHorizontal :size="18" /></UiIconButton
        ></template>
        <DirectorOverlays v-model:corner="corner" :corners="CORNERS">
          <label v-if="live"
            ><span>新的一球分析好就自動回放</span
            ><UiSwitch
              :model-value="link.cue.value.autoReplay"
              aria-label="自動回放"
              @update:model-value="setAutoReplay($event)"
          /></label>
        </DirectorOverlays>
      </UiPopover>
    </div>
  </section>
</template>

<style scoped>
.air {
  --tally: var(--line-2);
  min-width: 0;
}
.air.on {
  --tally: var(--onair);
}
.air header {
  height: 40px;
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
.air header :deep(.ui-button) {
  min-height: 32px;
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
  height: 64px;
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
.air__bar > .air__space {
  flex: 1;
}
.air__small :deep(.ui-tabs__trigger) {
  min-height: 36px;
  padding: 0 11px;
  font-size: var(--text-sm);
}
.air__after {
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: var(--s2);
  color: var(--text-2);
  font-size: var(--text-sm);
}
/* The words go first when the monitor is small. */
@media (max-width: 1180px) {
  .air__bar {
    gap: var(--s1);
  }
  .air__after > span,
  .air__again span {
    display: none;
  }
  .air__again {
    width: var(--tap);
    padding: 0;
  }
  .air__small :deep(.ui-tabs__trigger) {
    padding: 0 6px;
  }
}
.compact.air {
  padding: 4px 10px 8px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
}
.compact header {
  height: 44px;
  gap: 10px;
  padding-inline: 4px;
}
.compact header b {
  background: none;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text-2);
  padding: 0;
}
.compact header b:before {
  content: '';
  width: 7px;
  height: 7px;
  background: currentColor;
  border-radius: 50%;
}
.compact.on header b:before {
  background: var(--onair);
}
.compact.on header b {
  color: var(--text);
}
.monitor,
.rate {
  border: 0;
  background: none;
  color: var(--text-2);
  min-height: 44px;
  font: inherit;
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 2px;
  cursor: pointer;
}
.rate {
  color: var(--text);
  font-size: 15px;
  justify-content: center;
  background: var(--surface-2);
  border-radius: 10px;
  min-width: 52px;
  font-variant-numeric: tabular-nums;
}
.compact .air__line {
  height: auto;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  padding-inline: 4px;
}
.compact .air__done {
  flex-wrap: wrap;
  gap: 5px;
}
.compact .air__done b {
  flex-basis: 100%;
}
.compact .air__bar {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}
.compact .air__bar :deep(.ui-button) {
  min-width: 44px;
  min-height: 44px;
  padding: 0 7px;
  border-radius: 10px;
}
.compact .air__bar :deep(.ui-button--icon) {
  padding: 0;
}
.compact .air__again {
  background: none;
}
.compact .air__picture {
  margin: 0 auto 8px;
  border-radius: 8px;
  width: min(100%, 440px);
  outline: none;
}
.air__picture.collapsed {
  position: absolute;
  width: 2px;
  height: 1px;
  visibility: hidden;
  pointer-events: none;
  outline: none;
  overflow: hidden;
}
@media (max-width: 370px) {
  .compact.air {
    padding-inline: 6px;
  }
  .compact .air__bar {
    gap: 1px;
  }
  .air__part {
    font-size: 12px;
  }
  .rate {
    min-width: 44px;
  }
}
</style>
