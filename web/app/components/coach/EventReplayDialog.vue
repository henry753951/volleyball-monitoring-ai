<script setup lang="ts">
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  UserRoundPen,
} from 'lucide-vue-next'
import type { CoachRouteMapSideLabel } from '~/components/coach/BallRouteMap.vue'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import type { RosterPosition } from '~/lib/app/coreDomain'
import { formatActionTime, type CoachPlayerActionEvent } from '~/utils/coach/coachPlayerActions'
import { hitVar } from '~/utils/replay/hitColors'
import { coachEventReplayMediaUrl, coachEventReplayWindow } from '~/utils/coach/coachEventReplay'
import { requestMediaPause, requestMediaPlay } from '~/utils/media/mediaPlaybackIntent'

export type CoachReplayActorOption = {
  id: string
  label: string
  teamId: string
  teamLabel: string
  jerseyNumber: string
  playerName: string
  position: RosterPosition
  disabled?: boolean
  disabledReason?: string
}

const props = defineProps<{
  matchId: string
  open: boolean
  event: CoachPlayerActionEvent | null
  events?: CoachPlayerActionEvent[]
  replay: CoachRallyReplay | null
  sideLabels?: { left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }
  loading?: boolean
  /** The rally could not be read; it is tried again by itself. */
  error?: Error | null
  actorOptions?: ReadonlyArray<CoachReplayActorOption>
  selectedActorId?: string | null
  actorCorrectionPending?: boolean
  actorCorrectionError?: string | null
  /** Somebody in the picture has no name yet. */
  unnamedSeen?: boolean
}>()
const emit = defineEmits<{
  close: []
  select: [event: CoachPlayerActionEvent]
  'correct-actor': [actorRosterEntryId: string | null]
  retry: []
  /** Leaves for the list where the people of this rally get their names. */
  'name-people': []
}>()

/** The colour of the team, as in every other list. */
const kitOf = (event: CoachPlayerActionEvent) => {
  const tone = event.courtSide && props.sideLabels?.[event.courtSide].tone
  return tone ? `var(--${tone === 'red' ? 'away' : 'home'})` : null
}

const video = useTemplateRef<HTMLVideoElement>('video')
const playing = ref(false)
const currentTime = ref(0)
const mediaFailed = ref(false)

const rallyEvents = computed(() =>
  [...(props.events?.length ? props.events : props.event ? [props.event] : [])].sort(
    (left, right) => Number(BigInt(left.anchorTimeUs) - BigInt(right.anchorTimeUs)),
  ),
)
const activeEventIndex = computed(() =>
  rallyEvents.value.findIndex(event => event.id === props.event?.id),
)
const canSelectPrevious = computed(() => activeEventIndex.value > 0)
const canSelectNext = computed(
  () => activeEventIndex.value >= 0 && activeEventIndex.value < rallyEvents.value.length - 1,
)

const clip = computed(() => props.replay?.clip ?? null)
const clipEventTimeUs = computed(() => {
  const event = props.event
  const replay = props.replay
  if (!event || !replay) return '0'
  const contact = replay.analysis?.contact_events.find(
    candidate => candidate.anchor_time_us === event.anchorTimeUs,
  )
  const sourceIds = new Set(
    [contact?.key_point_id, contact?.source_key_point_id].filter((id): id is string => Boolean(id)),
  )
  return (
    replay.submission.key_points.find(
      keyPoint => sourceIds.has(keyPoint.id) && keyPoint.clip_time_us !== null,
    )?.clip_time_us ?? event.anchorTimeUs
  )
})
const replayWindow = computed(() =>
  coachEventReplayWindow(clipEventTimeUs.value, clip.value?.duration_us),
)
const eventSeconds = computed(() => replayWindow.value.eventSeconds)
const windowStart = computed(() => replayWindow.value.startSeconds)
const windowEnd = computed(() => replayWindow.value.endSeconds)
const windowDuration = computed(() => Math.max(0, windowEnd.value - windowStart.value))
const eventPosition = computed(() => {
  if (windowDuration.value <= 0) return 0
  return ((eventSeconds.value - windowStart.value) / windowDuration.value) * 100
})
const progress = computed(() => {
  if (windowDuration.value <= 0) return 0
  return ((currentTime.value - windowStart.value) / windowDuration.value) * 100
})
const clipSource = useClipSource(() => (props.open ? (clip.value?.url ?? null) : null))
const mediaUrl = computed(() =>
  clipSource.src.value
    ? coachEventReplayMediaUrl(clipSource.src.value, replayWindow.value)
    : undefined,
)
/** Until the first picture is there, the dark frame would look broken without a word. */
const pictureReady = ref(false)
function retryMedia() {
  mediaFailed.value = false
  clipSource.reload()
  video.value?.load()
}
const dialogTitle = computed(() => (props.event ? props.event.actionLabel : '擊球回放'))
const dialogDescription = computed(() => {
  const event = props.event
  if (!event) return ''
  return `第 ${event.setNumber} 局 第 ${event.rallyOrdinal} 球`
})
const rallyReplayUrl = computed(() => {
  const event = props.event
  return event
    ? `/matches/${props.matchId}/replay/${event.rallyId}?event_us=${event.anchorTimeUs}&from=players`
    : '#'
})

function relativeClock(value: number) {
  const tenths = Math.max(0, Math.round((value - windowStart.value) * 10))
  const seconds = Math.floor(tenths / 10)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${tenths % 10}`
}

function resetPlayback() {
  const element = video.value
  if (!element) return
  requestMediaPause(element)
  if (element.readyState >= HTMLMediaElement.HAVE_METADATA) {
    element.currentTime = windowStart.value
    currentTime.value = windowStart.value
  } else {
    currentTime.value = 0
  }
  playing.value = false
}

async function autoplayPlayback() {
  const element = video.value
  if (!element) return
  if (
    element.readyState >= HTMLMediaElement.HAVE_METADATA &&
    (element.currentTime < windowStart.value || element.currentTime >= windowEnd.value - 0.025)
  )
    element.currentTime = windowStart.value
  try {
    await requestMediaPlay(element)
  } catch {
    // Browsers may block autoplay; the visible play control remains available.
  }
  updatePlayback()
}

function handleLoadedMetadata() {
  mediaFailed.value = false
  resetPlayback()
  void autoplayPlayback()
}

function handleMediaError() {
  if (!mediaUrl.value) return
  // A bad copy on this device: the same clip comes from the network, without a word about it.
  if (clipSource.onDevice.value) return clipSource.reload()
  mediaFailed.value = true
  playing.value = false
}

function updatePlayback() {
  const element = video.value
  if (!element) return
  if (element.currentTime >= windowEnd.value - 0.025) {
    requestMediaPause(element)
    element.currentTime = windowEnd.value
  }
  currentTime.value = element.currentTime
  playing.value = !element.paused
}

async function togglePlayback() {
  const element = video.value
  if (!element) return
  if (!element.paused) {
    requestMediaPause(element)
    updatePlayback()
    return
  }
  if (element.currentTime >= windowEnd.value - 0.025) element.currentTime = windowStart.value
  try {
    await requestMediaPlay(element)
  } catch {
    // Safari may defer playback until the next direct tap; the control remains available.
  }
  updatePlayback()
}

function seekWithinWindow(event: Event) {
  const element = video.value
  if (!element) return
  const value = Number((event.target as HTMLInputElement).value)
  element.currentTime = Math.max(windowStart.value, Math.min(windowEnd.value, value))
  updatePlayback()
}

function selectRelative(offset: -1 | 1) {
  const target = rallyEvents.value[activeEventIndex.value + offset]
  if (target) emit('select', target)
}

const actorTeamId = ref('')
const actorOpen = ref(false)
const actorTeamTabs = computed(() => {
  const seen = new Set<string>()
  return (props.actorOptions ?? []).reduce<Array<{ value: string; label: string; count: number }>>(
    (tabs, option) => {
      if (seen.has(option.teamId)) return tabs
      seen.add(option.teamId)
      tabs.push({
        value: option.teamId,
        label: option.teamLabel,
        count: (props.actorOptions ?? []).filter(candidate => candidate.teamId === option.teamId)
          .length,
      })
      return tabs
    },
    [],
  )
})
const visibleActorOptions = computed(() => {
  const options = actorTeamId.value
    ? (props.actorOptions ?? []).filter(option => option.teamId === actorTeamId.value)
    : [...(props.actorOptions ?? [])]
  return [...options].sort(
    (left, right) =>
      Number.parseInt(left.jerseyNumber, 10) - Number.parseInt(right.jerseyNumber, 10) ||
      left.playerName.localeCompare(right.playerName, undefined, { sensitivity: 'base' }),
  )
})
watch(
  actorTeamTabs,
  tabs => {
    if (!tabs.some(tab => tab.value === actorTeamId.value)) actorTeamId.value = tabs[0]?.value ?? ''
  },
  { immediate: true },
)

function setActorOpen(open: boolean) {
  actorOpen.value = open
  if (!open) return
  actorTeamId.value =
    (props.actorOptions ?? []).find(option => option.id === props.selectedActorId)?.teamId ??
    actorTeamTabs.value[0]?.value ??
    ''
}

function positionLabel(position: RosterPosition) {
  return position === 'UNSPECIFIED' ? '' : position
}

const hits = useTemplateRef<HTMLElement>('hits')
/** The list scrolls on its own; scrollIntoView would also move the page behind it. */
async function showActiveHit() {
  await nextTick()
  const box = hits.value
  const row = box?.querySelector<HTMLElement>('.is-active')
  if (!box || !row) return
  if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
  else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
    box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
}
watch(() => [props.open, props.event?.id, clip.value?.id], showActiveHit, { flush: 'post' })

function selectActor(actorRosterEntryId: string | null) {
  emit('correct-actor', actorRosterEntryId)
  actorOpen.value = false
}

watch(
  () => [props.open, props.event?.id, mediaUrl.value] as const,
  async ([open]) => {
    actorOpen.value = false
    if (!open) return
    mediaFailed.value = false
    pictureReady.value = false
    await nextTick()
    const element = video.value
    if (!element || element.readyState < HTMLMediaElement.HAVE_METADATA) return
    pictureReady.value = element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
    resetPlayback()
    void autoplayPlayback()
  },
)
</script>

<template>
  <UiAnimatedModal
    :open="open"
    :title="dialogTitle"
    :description="dialogDescription"
    width="full"
    @close="emit('close')"
  >
    <div v-if="event && clip" class="event-replay" :style="{ '--hit': hitVar(event.actionKey) }">
      <div class="event-replay__stage">
        <video
          ref="video"
          :key="`${clip.id}:${event.id}`"
          :src="mediaUrl"
          playsinline
          preload="auto"
          :aria-label="`${event.actionLabel}的影片`"
          @click="togglePlayback"
          @loadedmetadata="handleLoadedMetadata"
          @loadeddata="pictureReady = true"
          @error="handleMediaError"
          @timeupdate="updatePlayback"
          @play="updatePlayback"
          @pause="updatePlayback"
          @ended="resetPlayback"
        />
        <UiState
          v-if="mediaFailed"
          class="event-replay__failed"
          kind="error"
          title="影片暫時讀不到"
          line="球路和擊球紀錄還是可以看。"
          @retry="retryMedia"
        />
        <span v-else-if="!pictureReady" class="event-replay__wait" role="status">影片載入中</span>
        <button
          v-else-if="!playing"
          type="button"
          class="event-replay__center-play"
          aria-label="播放"
          @click="togglePlayback"
        >
          <Play :size="28" fill="currentColor" />
        </button>
      </div>

      <aside class="event-replay__side">
        <CoachBallRouteMap
          class="event-replay__map"
          :events="rallyEvents"
          label="這個回合的球路"
          :side-labels="sideLabels"
          :selected-event-id="event.id"
          @select="emit('select', $event)"
        />
        <div ref="hits" class="event-replay__hits" role="group" aria-label="這個回合的擊球">
          <UiRow
            v-for="(rallyEvent, index) in rallyEvents"
            :key="rallyEvent.id"
            button
            :active="rallyEvent.id === event.id"
            :number="index + 1"
            :edge="kitOf(rallyEvent)"
            @click="emit('select', rallyEvent)"
          >
            <span class="event-replay__hit"
              ><i :style="{ background: hitVar(rallyEvent.actionKey) }" />{{
                rallyEvent.actionLabel
              }}</span
            >
            <template #trail
              ><time class="event-replay__at">{{
                formatActionTime(rallyEvent.anchorTimeUs)
              }}</time></template
            >
          </UiRow>
        </div>
        <footer class="event-replay__more">
          <UiPopover
            :open="actorOpen"
            side="top"
            align="start"
            content-class="coach-replay-actor-popover"
            aria-label="修改擊球球員"
            @update:open="setActorOpen"
          >
            <template #trigger>
              <UiButton variant="ghost" :loading="actorCorrectionPending"
                ><UserRoundPen :size="18" />改球員</UiButton
              >
            </template>
            <div class="event-replay__actors">
              <strong>這一球是誰打的？</strong>
              <div v-if="unnamedSeen" class="event-replay__unnamed">
                <p>畫面中有人還沒有名字，先指定他們是誰，才選得到。</p>
                <UiButton variant="secondary" block @click="emit('name-people')"
                  >去指定這個回合的人</UiButton
                >
              </div>
              <UiTabs
                v-if="actorTeamTabs.length > 1"
                v-model="actorTeamId"
                fill
                :options="actorTeamTabs"
                aria-label="選擇球隊"
              />
              <UiScrollArea class="event-replay__actor-scroll">
                <UiRow
                  button
                  title="不指定，用自動辨識"
                  :active="selectedActorId === null"
                  :disabled="actorCorrectionPending"
                  @click="selectActor(null)"
                  ><template v-if="selectedActorId === null" #trail><Check :size="18" /></template
                ></UiRow>
                <UiRow
                  v-for="option in visibleActorOptions"
                  :key="option.id"
                  button
                  :number="option.jerseyNumber"
                  :title="option.playerName"
                  :sub="option.disabledReason ?? positionLabel(option.position)"
                  :active="selectedActorId === option.id"
                  :disabled="option.disabled || actorCorrectionPending"
                  @click="selectActor(option.id)"
                  ><template v-if="selectedActorId === option.id" #trail
                    ><Check :size="18" /></template
                ></UiRow>
                <p v-if="!visibleActorOptions.length" class="event-replay__nobody">
                  名單裡還沒有球員。
                </p>
              </UiScrollArea>
            </div>
          </UiPopover>
          <!-- Not closed first: that goes a step back and would undo the way to the rally. -->
          <UiButton variant="ghost" :to="rallyReplayUrl"
            >看整個回合<ArrowUpRight :size="18"
          /></UiButton>
          <p v-if="actorCorrectionError" class="event-replay__error" role="alert">
            {{ actorCorrectionError }}
          </p>
        </footer>
      </aside>

      <div class="event-replay__controls">
        <UiIconButton
          size="lg"
          variant="primary"
          :label="playing ? '暫停' : '播放'"
          :disabled="mediaFailed"
          @click="togglePlayback"
          ><Pause v-if="playing" :size="20" fill="currentColor" /><Play
            v-else
            :size="20"
            fill="currentColor"
        /></UiIconButton>
        <UiIconButton size="lg" label="從頭重播" :disabled="mediaFailed" @click="resetPlayback"
          ><RotateCcw :size="20"
        /></UiIconButton>
        <div
          class="event-replay__timeline"
          :style="{
            '--progress': Math.max(0, Math.min(1, progress / 100)),
            '--moment': `${eventPosition}%`,
          }"
        >
          <span class="event-replay__line"><i /></span>
          <span class="event-replay__moment">{{ event.actionLabel }}</span>
          <input
            type="range"
            :disabled="mediaFailed"
            :min="windowStart"
            :max="windowEnd"
            :value="currentTime"
            step="0.01"
            aria-label="影片進度"
            @input="seekWithinWindow"
          />
        </div>
        <time>{{ relativeClock(currentTime) }} / {{ relativeClock(windowEnd) }}</time>
        <div class="event-replay__steps">
          <UiButton
            variant="ghost"
            size="lg"
            :disabled="!canSelectPrevious"
            @click="selectRelative(-1)"
            ><ChevronLeft :size="20" />上一球</UiButton
          >
          <UiButton variant="ghost" size="lg" :disabled="!canSelectNext" @click="selectRelative(1)"
            >下一球<ChevronRight :size="20"
          /></UiButton>
        </div>
      </div>
    </div>
    <UiState
      v-else-if="error && !replay"
      kind="error"
      title="影片讀不到"
      line="會自動再試。"
      :error="error"
      :retrying="loading"
      @retry="emit('retry')"
    />
    <UiSkeleton v-else-if="loading" shape="panel" class="event-replay__loading" />
    <UiState v-else title="這一球沒有影片" line="影片處理好之後，會出現在這裡。" />
  </UiAnimatedModal>
</template>

<style scoped>
.event-replay {
  height: min(720px, calc(86dvh - 64px));
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(300px, 32%, 400px);
  grid-template-rows: minmax(0, 1fr) auto;
  background: var(--bg);
}
.event-replay__stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #000;
}
.event-replay__stage video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  cursor: pointer;
}
.event-replay__failed {
  position: absolute;
  inset: 0;
  background: #0b0d10d9;
}
.event-replay__wait {
  position: absolute;
  top: 50%;
  left: 50%;
  color: var(--text-2);
  font-size: var(--text-sm);
  transform: translate(-50%, -50%);
}
.event-replay__center-play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 68px;
  height: 68px;
  display: grid;
  place-items: center;
  padding: 0 0 0 4px;
  border: 0;
  border-radius: 50%;
  background: #0b0d10d9;
  color: #fff;
  cursor: pointer;
  transform: translate(-50%, -50%);
}
.event-replay__side {
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  border-left: 1px solid var(--line);
}
.event-replay__map {
  border-radius: 0;
}
.event-replay__hits {
  position: relative;
  min-height: 0;
  overflow-y: auto;
  border-top: 1px solid var(--line);
  overscroll-behavior: contain;
}
.event-replay__hit {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: var(--weight-strong);
}
.event-replay__hit i {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}
.event-replay__at,
.event-replay__controls time {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.event-replay__more {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: var(--s1);
  border-top: 1px solid var(--line);
}
.event-replay__more :deep(.ui-button) {
  color: var(--text);
}
.event-replay__error {
  width: 100%;
  margin: 0;
  padding: var(--s1) var(--s3) var(--s2);
  color: var(--bad);
  font-size: var(--text-sm);
}
:global(.coach-replay-actor-popover) {
  width: min(330px, calc(100vw - 32px));
}
.event-replay__actors {
  display: grid;
  gap: var(--s2);
}
.event-replay__actors > strong {
  padding: 6px var(--s2) 0;
  font-size: var(--text-md);
}
.event-replay__unnamed {
  padding: 0 var(--s2);
}
.event-replay__unnamed p {
  margin: 0 0 var(--s2);
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: 1.5;
}
.event-replay__actor-scroll {
  height: min(330px, 46dvh);
}
.event-replay__nobody {
  margin: 0;
  padding: var(--s4);
  color: var(--text-2);
  font-size: var(--text-md);
}
.event-replay__controls {
  min-height: 64px;
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: var(--s2);
  padding: var(--s1) var(--s3);
  border-top: 1px solid var(--line);
}
.event-replay__timeline {
  position: relative;
  height: 52px;
  min-width: 0;
  flex: 1;
  margin: 0 var(--s2);
}
.event-replay__line {
  position: absolute;
  right: 0;
  bottom: 14px;
  left: 0;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--surface-3);
}
.event-replay__line i {
  width: 100%;
  height: 100%;
  display: block;
  background: var(--fill);
  transform: scaleX(var(--progress));
  transform-origin: 0 50%;
}
.event-replay__moment {
  position: absolute;
  top: 2px;
  left: var(--moment);
  font-size: var(--text-sm);
  line-height: 1.5;
  transform: translateX(-50%);
  white-space: nowrap;
}
.event-replay__moment::after {
  position: absolute;
  top: 28px;
  left: 50%;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--hit);
  box-shadow: 0 0 0 3px var(--bg);
  content: '';
  transform: translateX(-50%);
}
.event-replay__timeline input {
  position: absolute;
  inset: 4px 0;
  width: 100%;
  height: 44px;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.event-replay__timeline:has(input:focus-visible) .event-replay__line {
  outline: 2px solid var(--focus);
  outline-offset: 4px;
}
.event-replay__steps {
  display: flex;
}
.event-replay__steps :deep(.ui-button) {
  padding-inline: 10px;
  color: var(--text);
}
.event-replay__loading {
  height: min(560px, 60dvh);
  padding: var(--s4);
}
@media (max-width: 760px) {
  .event-replay {
    height: auto;
    grid-template-columns: 1fr;
    grid-template-rows: auto;
  }
  .event-replay__stage {
    aspect-ratio: 16 / 9;
  }
  .event-replay__side {
    max-height: 420px;
    grid-row: 3;
    border-left: 0;
  }
  .event-replay__controls time {
    display: none;
  }
}
</style>
