<script setup lang="ts">
import { useCinema } from '~/composables/replay/useCinema'
import { usePhone } from '~/composables/app/usePhone'
import { pointFocus } from '~/utils/replay/pointPlay'
import { pointReasons } from '~/utils/replay/pointReason'
import { rallyStories, storyTitle } from '~/utils/match/rallyStory'
import {
  Gauge,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-vue-next'
import { useLocalStorage } from '@vueuse/core'
import type { ReplayLayers } from '~/composables/replay/useReplayLayers'
import { emptyVideo } from '~/utils/media/emptyVideo'
import { requestMediaPause } from '~/utils/media/mediaPlaybackIntent'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/media/overlayFrameTimeline'
import { createReplayClock, formatClock } from '~/utils/replay/replayClock'
import { coachRallyNeighbours, coachRallyScore } from '~/utils/coach/coachPresentation'
import {
  namedTracks,
  personLabel,
  replayTouches,
  touchIndexAt,
  trackSides,
  type ReplayTouch,
} from '~/utils/replay/replayTouches'
import { hallSigns } from '~/utils/stage/hallSigns'
import { ballRoute } from '~/utils/stage/stageBallRoute'
import { rallyClipUrl, rallyEdition } from '~/utils/stage/stagePresentation'
import { MOMENT_LABELS, stageMoments, type StageMoment } from '~/utils/stage/stageHighlights'
import { resolveVideoContentRect } from '~/utils/media/videoContentRect'

// The same page for every rally of a match: full screen, speed and sound survive the next one.
definePageMeta({ key: route => `replay-${String(route.params.matchId)}` })

const STEP_S = 5
/** A touch is shown with the moment before it. */
const LEAD_S = 1
const CLIP_RETRY_MS = [2_000, 4_000, 8_000, 15_000]
const RATES = ['0.25', '0.5', '0.75', '1', '1.5', '2'].map(value => ({ value, label: value }))

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const rallyId = computed(() => String(route.params.rallyId))
const matchState = useCoachMatchState(matchId, { refreshIntervalMs: 0 })
const match = computed(() => matchState.data.value?.match ?? null)
const { replay, pending, error, retry } = useRallyReplay(rallyId, () =>
  rallyEdition(match.value?.rallies.find(item => item.id === rallyId.value)),
)

/* The clip */
const video = useTemplateRef<HTMLVideoElement>('video')
const media = useTemplateRef<HTMLElement>('media')
const clip = useClipSource(() => replay.value?.clip?.url ?? null)
/** Safari draws the first picture only when it is asked for a moment, however small. */
const source = computed(() => (clip.src.value ? `${clip.src.value}#t=0.001` : undefined))
const clock = createReplayClock()
const playing = ref(false)
const waiting = ref(false)
const shown = ref(false)
const ended = ref(false)
const failed = ref(false)
const smooth = ref(false)
const mediaDuration = ref(0)
const videoSize = shallowRef({ width: 0, height: 0 })
const mediaSize = shallowRef({ width: 0, height: 0 })
const rate = useState('replay-rate', () => '1')
const muted = useLocalStorage('vollyai-replay-muted', false, { initOnMounted: true })
const clipSeconds = computed(() => Number(replay.value?.clip?.duration_us ?? 0) / 1_000_000)
const duration = computed(() => mediaDuration.value || clipSeconds.value)
const fps = computed(() => {
  const value = replay.value?.clip?.fps
  return value?.num ? value.num / value.den : 60
})

/* The AI layers */
const { layers: chosen, apply: applyLayers } = useReplayLayers()
const saver = useDataSaver()
/** On a line that has to be spared, the layers come only when the coach asks for them. */
const asked = ref(false)
const layers = computed<ReplayLayers>(() => ({
  ...chosen.value,
  on: chosen.value.on && (!saver.active.value || asked.value),
}))
const allPlayers = useLocalStorage('vollyai-replay-all-players', true, { initOnMounted: true })
const analysisId = computed(() => replay.value?.analysis?.id ?? null)
const overlay = useAnalysisFrameChunks(
  analysisId,
  clock.frame,
  computed(() => Boolean(analysisId.value) && layers.value.on),
)
function updateLayers(value: ReplayLayers) {
  asked.value = value.on
  applyLayers(value)
}
const overlayNote = computed(() => {
  if (!replay.value) return null
  if (!replay.value.analysis) return '這個回合還沒有分析'
  return layers.value.on && overlay.retrying.value ? '疊圖稍後補上' : null
})

const touches = computed(() => replayTouches(replay.value))
const sides = computed(() => trackSides(replay.value))
const route3d = computed(() => ballRoute(replay.value))
const named = computed(() => namedTracks(replay.value))
const kits = matchKits
/** A team keeps its colour when the sides change, like on the score and the desk. */
const colors = computed(() => {
  const home = match.value?.teams[0]?.id
  const swapped = Boolean(home) && replay.value?.rally.right_team.id === home
  const own = swapped
    ? { left: kits.value.away, right: kits.value.home }
    : { left: kits.value.home, right: kits.value.away }
  return { ...own, signs: match.value ? hallSigns(match.value, activeRally.value) : null }
})
const teamName = (side: 'left' | 'right') => {
  const rally = replay.value?.rally
  const team = side === 'left' ? rally?.left_team : rally?.right_team
  return team?.name || team?.shortName || ''
}
const analytics = useCoachAnalytics(matchId, { profile: 'summary' })
const result = computed(() => {
  if (!match.value) return null
  const story = rallyStories(match.value, analytics.data.value).find(
    item => item.rallyId === rallyId.value,
  )
  if (!story) return null
  const [home, away] = match.value.teams
  return {
    text: storyTitle(story, { home: home?.name ?? '', away: away?.name ?? '' }),
    why: pointReasons(match.value, analytics.data.value).get(rallyId.value)?.short ?? '',
    score: story.side ? `${story.home} : ${story.away}` : null,
    edge: story.side ? kits.value[story.side] : null,
  }
})
const courtLarge = useLocalStorage('vollyai-large-court', false, { initOnMounted: true })

/* The rally before and after, inside the filter the coach came with */
const show = computed(() => {
  const value = Array.isArray(route.query.show) ? route.query.show[0] : route.query.show
  return value && Object.hasOwn(MOMENT_LABELS, value) ? (value as StageMoment['kind']) : null
})
const steps = computed(() => {
  const all = match.value?.rallies ?? []
  if (!show.value || !match.value || !analytics.data.value) return all
  const kept = new Set(
    stageMoments(match.value, analytics.data.value)
      .filter(moment => moment.kind === show.value)
      .map(moment => moment.rallyId),
  )
  // A rally from outside the filter, opened by its address, still needs its neighbours.
  return kept.has(rallyId.value) ? all.filter(rally => kept.has(rally.id)) : all
})
const neighbours = computed(() => coachRallyNeighbours(steps.value, rallyId.value))
const filterNote = computed(() => {
  if (!show.value || steps.value === match.value?.rallies) return null
  const order = [...steps.value].sort(
    (a, b) => a.set_number - b.set_number || a.ordinal - b.ordinal,
  )
  const place = order.findIndex(rally => rally.id === rallyId.value)
  return place < 0 ? null : `${MOMENT_LABELS[show.value]} ${place + 1} / ${order.length}`
})
const rallyStatus = useCoachRallyStatus()
watchEffect(() => {
  // The match already knows the number, so the bar works while the replay is on its way.
  const listed = match.value?.rallies.find(rally => rally.id === rallyId.value)
  const value = replay.value?.rally ?? listed
  rallyStatus.value = value
    ? {
        setNumber: value.display_set_number,
        rallyOrdinal: value.display_ordinal,
        contactCount: replay.value
          ? touches.value.filter(touch => !touch.landing).length
          : (listed?.submission.contact_count ?? 0),
        previousRallyId: neighbours.value.previous,
        nextRallyId: neighbours.value.next,
        filter: filterNote.value,
      }
    : null
})
function openRally(id: string | null) {
  if (!id) return
  const { event_us: _moment, ...query } = route.query
  void navigateTo({ path: `/matches/${matchId.value}/replay/${id}`, query }, { replace: true })
}
// Only when this picture has enough: the next one must not take its line.
watch(
  () => [smooth.value, neighbours.value.next, neighbours.value.previous] as const,
  ([ready, next, previous]) => {
    if (!ready) return
    const urlOf = (id: string | null) => {
      const rally = match.value?.rallies.find(item => item.id === id)
      const url = rally?.submission.clip?.status === 'completed' ? rallyClipUrl(rally) : null
      return url ? [url] : []
    }
    prefetchRallyReplay(next)
    prefetchClips(urlOf(next), 'next')
    if (saver.active.value) return
    prefetchRallyReplay(previous)
    prefetchClips(urlOf(previous), 'soon')
  },
)

/* Playback */
function showFrame(seconds: number) {
  const timing = overlay.manifest.value?.frame_timing
  const us = String(Math.max(0, Math.round(seconds * 1_000_000)))
  const rateOf = replay.value?.clip?.fps
  clock.seconds.value = seconds
  if (timing)
    clock.frame.value = resolveFrameFromTimeline(us, timing.clip_time_us, timing.clip_end_time_us)
  else if (rateOf?.num)
    clock.frame.value = resolveFrameFromRate(us, rateOf, String(Number.MAX_SAFE_INTEGER))
}
const motion = useMotionSettings('coach')
function finish() {
  if (ended.value) return
  ended.value = true
  playing.value = waiting.value = false
}
const activeRally = computed(() => match.value?.rallies.find(r => r.id === rallyId.value))
const pointHit = computed(() => pointFocus(analytics.data.value, activeRally.value))
const {
  reel,
  play,
  seek,
  showCentrePlay,
  motionVisible,
  loadMotion,
  wholeCourt,
  pictureLayers,
  motionProps,
  pickerProps,
} = useCoachPlayback({
  eligible: () => pointHit.value,
  decided: () => !!activeRally.value?.scoring_team_id,
  video,
  duration,
  showFrame,
  run: analysisId,
  fps,
  clipTimeUs: () => overlay.manifest.value?.frame_timing?.clip_time_us,
  chunk: overlay.currentChunk,
  route: route3d,
  kits: colors,
  layers,
  motion,
  court: { saveData: saver.active },
  clock,
  touches,
  playing,
  ended,
  rate,
  finish,
})
const { highlight, available, motionFrames } = reel
let callback = 0
function follow(element: HTMLVideoElement) {
  if (typeof element.requestVideoFrameCallback !== 'function') return
  callback = element.requestVideoFrameCallback((_now, metadata) => {
    // A last picture of the clip before may still arrive after the next rally was opened.
    if (shown.value || element.readyState >= 2) showFrame(metadata.mediaTime)
    follow(element)
  })
}
function onTime() {
  // Without frame callbacks the clock of the player has to do.
  if (video.value && !callback) showFrame(video.value.currentTime)
}
function togglePlayback() {
  if (reel.toggleImpact()) return
  if (video.value?.paused === false) requestMediaPause(video.value)
  else void play()
}
function stepFrame(by: -1 | 1) {
  if (!video.value) return
  requestMediaPause(video.value)
  seek(video.value.currentTime + by / fps.value)
}
function pickTouch(touch: ReplayTouch) {
  seek(touch.seconds - LEAD_S)
  void play()
}

/** After the next rally was opened from a running one, it runs too. */
let resume = false
/** Where to go on after the source was changed in the middle of the clip. */
let resumeAt: number | null = null
let clipFailures = 0
let clipTimer: ReturnType<typeof setTimeout> | undefined
watch(rallyId, () => {
  reel.cancel()
  reel.ready([])
  resume = playing.value || ended.value
  resumeAt = null
  clearTimeout(clipTimer)
  clipFailures = 0
  failed.value = shown.value = ended.value = smooth.value = waiting.value = false
  mediaDuration.value = 0
  clock.seconds.value = 0
  clock.frame.value = 0
})
function onMetadata() {
  const element = video.value
  if (!element) return
  element.playbackRate = Number(rate.value)
  mediaDuration.value = Number.isFinite(element.duration) ? element.duration : 0
  videoSize.value = { width: element.videoWidth, height: element.videoHeight }
  const moment = Array.isArray(route.query.event_us)
    ? route.query.event_us[0]
    : route.query.event_us
  if (resumeAt !== null) seek(resumeAt)
  else if (moment && /^\d+$/.test(moment)) seek(Number(moment) / 1_000_000 - LEAD_S)
  resumeAt = null
  if (resume) void play()
  resume = false
}
function onPicture() {
  shown.value = true
  failed.value = false
  clipFailures = 0
}
function reloadClip() {
  clearTimeout(clipTimer)
  clip.reload()
  video.value?.load()
}
function onClipError() {
  reel.skip()
  if (!clip.src.value) return
  if (clip.onDevice.value) {
    // The copy on this device cannot be read; the same clip goes on from the network.
    if (shown.value) resumeAt = clock.seconds.value
    resume ||= playing.value
    shown.value = false
    clip.reload()
    return
  }
  failed.value = true
  waiting.value = false
  const delay = CLIP_RETRY_MS[Math.min(clipFailures, CLIP_RETRY_MS.length - 1)]
  clipFailures += 1
  clearTimeout(clipTimer)
  clipTimer = setTimeout(reloadClip, delay)
}
watch(rate, value => {
  if (video.value && !highlight.value) video.value.playbackRate = Number(value)
  rateOpen.value = false
})
watch(video, (element, before) => {
  if (before && callback) before.cancelVideoFrameCallback(callback)
  callback = 0
  if (element) follow(element)
})
watch(overlay.manifest, () => video.value && showFrame(video.value.currentTime))

/* Room */
const rateOpen = ref(false)
const hitsOpen = useState('coach-replay-timeline-details-open', () => false)
const phone = usePhone()
const { cinema, spread, quiet, tap, call } = useCinema(
  () => playing.value,
  () => togglePlayback(),
)
const large = ref(false)
const picture = computed(() => {
  const rect = resolveVideoContentRect(
    { x: 0, y: 0, ...mediaSize.value },
    videoSize.value.width,
    videoSize.value.height,
  )
  return {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  }
})
/** The whole document goes full screen, because menus and the list of hits live under <body>. */
async function toggleLarge() {
  if (spread.value) return void (spread.value = false)
  if (large.value) {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined)
    large.value = false
    return
  }
  const page = document.documentElement
  if (page.requestFullscreen) await page.requestFullscreen().catch(() => undefined)
  else if (window.innerWidth < 700) return void (spread.value = true)
  large.value = true
}
function onFullscreen() {
  if (!document.fullscreenElement) large.value = false
}

/** Here every key has a meaning of its own; on a plain button only the space bar has one. */
const OWN_KEYS =
  'input, textarea, select, [contenteditable="true"], [role="slider"], [role="tab"], [role="menuitem"], [role="dialog"]'
const PRESSED = 'a, button, summary, [role="button"]'
function onKey(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.target instanceof Element) {
    if (event.target.closest(OWN_KEYS)) return
    if (event.code === 'Space' && event.target.closest(PRESSED)) return
  }
  const now = clock.seconds.value
  const actions: Record<string, () => void> = {
    Space: togglePlayback,
    KeyK: togglePlayback,
    ArrowLeft: () => seek(now - STEP_S),
    ArrowRight: () => seek(now + STEP_S),
    Comma: () => stepFrame(-1),
    Period: () => stepFrame(1),
    ArrowUp: () => openRally(neighbours.value.previous),
    ArrowDown: () => openRally(neighbours.value.next),
    KeyM: () => (muted.value = !muted.value),
    KeyF: () => void toggleLarge(),
    Escape: () => large.value && void toggleLarge(),
  }
  const action = actions[event.code]
  if (!action || (event.repeat && ['Space', 'KeyK', 'KeyF', 'KeyM'].includes(event.code))) return
  event.preventDefault()
  action()
}

let observer: ResizeObserver | null = null
watch(media, element => {
  observer?.disconnect()
  if (!element) return
  mediaSize.value = { width: element.clientWidth, height: element.clientHeight }
  observer = new ResizeObserver(([entry]) => {
    if (entry)
      mediaSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }
  })
  observer.observe(element)
})
onMounted(() => {
  document.addEventListener('keydown', onKey)
  document.addEventListener('fullscreenchange', onFullscreen)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', onFullscreen)
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  observer?.disconnect()
  clearTimeout(clipTimer)
  if (video.value && callback) video.value.cancelVideoFrameCallback(callback)
  if (video.value) emptyVideo(video.value)
  rallyStatus.value = null
  hitsOpen.value = false
})

/** Only for the list, which is closed most of the time. */
const currentTouch = computed(() =>
  hitsOpen.value ? touchIndexAt(touches.value, clock.frame.value) : -1,
)
const touchDetail = (touch: ReplayTouch) =>
  [
    touch.side && teamName(touch.side),
    touch.landing ? null : (personLabel(touch.person) ?? '球員未辨識'),
    touch.kmh ? `約 ${touch.kmh} km/h` : null,
  ]
    .filter(Boolean)
    .join(' · ')
</script>

<template>
  <section class="surface-dark replay" :class="{ 'is-large': large, cinema, quiet }">
    <h1 class="page-heading" tabindex="-1">
      {{
        replay
          ? `第 ${replay.rally.display_set_number} 局 第 ${replay.rally.display_ordinal} 球`
          : '回放'
      }}
    </h1>
    <template v-if="replay || (pending && !error)">
      <div class="replay__top" :class="{ 'is-court': courtLarge }">
        <div ref="media" :aria-busy="waiting || !shown" class="replay__media">
          <video
            v-show="!replay || replay.clip"
            ref="video"
            :class="{ 'is-shown': shown }"
            :src="source"
            :muted="muted"
            playsinline
            :preload="saver.active.value ? 'metadata' : 'auto'"
            aria-label="這個回合的影片"
            @click="tap"
            @loadedmetadata="onMetadata"
            @loadeddata="onPicture"
            @canplaythrough="smooth = true"
            @timeupdate="onTime"
            @play="((playing = true), (ended = false))"
            @pause="reel.onPause"
            @playing="waiting = false"
            @waiting="waiting = true"
            @canplay="waiting = false"
            @ended="reel.onEnded"
            @seeking="ended = false"
            @seeked="video && showFrame(video.currentTime)"
            @error="onClipError"
          />
          <div v-if="replay?.analysis && shown" class="replay__overlay" :style="picture">
            <ReplayOverlay
              v-if="wholeCourt && layers.on"
              :key="analysisId ?? undefined"
              :clock="clock"
              :chunk="overlay.currentChunk.value"
              :layers="pictureLayers"
              :touches="touches"
              :sides="sides"
              :named="named"
              :colors="colors"
              :fps="fps"
            />
            <MotionLayer
              v-if="loadMotion"
              v-show="motionVisible"
              v-bind="motionProps"
              :nearby="overlay.nearby?.value"
            />
          </div>
          <CoachPointResult
            v-if="(highlight || reel.resultVisible.value) && match && activeRally"
            :match="match"
            :analytics="analytics.data.value"
            :over="reel.resultVisible.value"
            :rally="activeRally"
            :style="picture"
          />
          <UiState v-if="replay && !replay.clip" title="影片還在處理" line="好了就會出現在這裡。" />
          <UiState
            v-else-if="failed && !shown"
            kind="error"
            title="影片暫時讀不到"
            line="會自動再試，球路還是可以看。"
            @retry="reloadClip"
          />
          <template v-else>
            <p v-if="overlayNote && !motionVisible" class="replay__note" role="status">
              {{ overlayNote }}
            </p>
            <span v-if="!shown || (waiting && !motionVisible)" class="replay__wait" role="status"
              >影片載入中</span
            >
            <div v-else-if="ended && showCentrePlay" class="replay__end">
              <UiButton variant="secondary" size="lg" @click="play"
                ><RotateCcw :size="20" />重播</UiButton
              >
              <UiButton
                v-if="neighbours.next"
                size="lg"
                class="replay__next"
                @click="openRally(neighbours.next)"
                ><Play :size="18" fill="currentColor" />下一球</UiButton
              >
            </div>
            <button
              v-else-if="!playing && showCentrePlay"
              type="button"
              class="replay__play"
              aria-label="播放"
              @click="play"
            >
              <Play :size="30" fill="currentColor" />
            </button>
          </template>
        </div>
        <CourtPathView
          :video="video"
          :timeline="overlay.manifest.value?.frame_timing?.clip_time_us"
          :motion-frames="motionFrames"
          class="replay__court"
          :clock="clock"
          :paths="replay?.analysis?.paths ?? []"
          :route="route3d"
          :touches="touches"
          :chunk="overlay.currentChunk.value"
          :sides="sides"
          :named="named"
          :left-team="teamName('left')"
          :right-team="teamName('right')"
          :colors="colors"
          :show-others="allPlayers"
          :show-names="layers.names"
          :fps="fps"
          :loading="!replay"
          :large="phone ? undefined : courtLarge"
          @enlarge="courtLarge = $event"
          @pick="pickTouch"
        />
      </div>

      <ReplayTimeline
        class="replay__time"
        :clock="clock"
        :duration="duration"
        :touches="touches"
        @seek="(call(), seek($event))"
        @pick="pickTouch"
      />

      <div class="replay__controls" role="group" aria-label="播放控制">
        <div class="replay__group">
          <UiIconButton size="lg" label="倒退 5 秒" @click="seek(clock.seconds.value - STEP_S)"
            ><RotateCcw :size="22"
          /></UiIconButton>
          <UiIconButton
            size="lg"
            variant="primary"
            :label="ended ? '重播' : playing ? '暫停' : '播放'"
            :disabled="!replay?.clip"
            @click="togglePlayback"
            ><RotateCcw v-if="ended" :size="20" /><Pause
              v-else-if="playing"
              :size="22"
              fill="currentColor" /><Play v-else :size="22" fill="currentColor"
          /></UiIconButton>
          <UiButton
            v-if="highlight || available"
            class="replay__highlight"
            :variant="highlight ? 'secondary' : 'ghost'"
            :aria-label="highlight ? '跳過精彩重播' : '精彩重播'"
            @click="highlight ? reel.skip() : reel.replayHighlight()"
          >
            <template v-if="highlight">跳過</template>
            <template v-else><span>精彩</span>重播</template>
          </UiButton>
          <UiIconButton
            v-if="ended && motionVisible && neighbours.next"
            size="lg"
            label="下一球"
            @click="openRally(neighbours.next)"
            ><SkipForward :size="22"
          /></UiIconButton>
          <UiIconButton
            v-else
            size="lg"
            label="前進 5 秒"
            @click="seek(clock.seconds.value + STEP_S)"
            ><RotateCw :size="22"
          /></UiIconButton>
        </div>
        <p v-if="result" class="replay__result">
          <i v-if="result.edge" :style="{ background: result.edge }" /><b v-if="result.score">{{
            result.score
          }}</b
          ><span
            >{{ result.text }}<small v-if="result.why">{{ result.why }}</small></span
          >
        </p>
        <span v-else />
        <div class="replay__group">
          <UiPopover v-model:open="rateOpen" side="top" align="end" aria-label="播放速度">
            <template #trigger
              ><UiButton
                variant="ghost"
                size="lg"
                class="replay__rate"
                :disabled="!!highlight"
                aria-label="播放速度"
                ><Gauge :size="21" />{{ highlight ? reel.highlightRate : rate }}×</UiButton
              ></template
            >
            <UiTabs v-model="rate" :options="RATES" aria-label="播放速度" />
          </UiPopover>
          <UiIconButton size="lg" :label="muted ? '開啟聲音' : '靜音'" @click="muted = !muted"
            ><VolumeX v-if="muted" :size="21" /><Volume2 v-else :size="21"
          /></UiIconButton>
          <ReplayLayerPicker
            v-if="phone && !cinema"
            v-model:motion="motion"
            v-bind="pickerProps"
            compact
            @apply="updateLayers"
          >
            <label class="all-players"
              >球場上的其他球員<UiSwitch v-model="allPlayers" aria-label="球場上的其他球員"
            /></label>
          </ReplayLayerPicker>
          <UiIconButton
            size="lg"
            :label="large || spread ? '離開全螢幕' : '全螢幕'"
            @click="toggleLarge"
            ><Minimize2 v-if="large || spread" :size="21" /><Maximize2 v-else :size="21"
          /></UiIconButton>
        </div>
      </div>

      <div
        v-if="!phone && !cinema"
        class="replay__picker"
        @keydown.left.stop
        @keydown.right.stop
        @keydown.up.stop
        @keydown.down.stop
      >
        <ReplayLayerPicker v-model:motion="motion" v-bind="pickerProps" @apply="updateLayers">
          <label class="all-players"
            >右側球場的其他球員<UiSwitch v-model="allPlayers" aria-label="球場上的其他球員"
          /></label>
        </ReplayLayerPicker>
      </div>
      <UiSheet v-model:open="hitsOpen" title="擊球明細" description="點一球就從那裡播放">
        <UiRow
          v-for="touch in touches"
          :key="touch.id"
          button
          :active="touch.index === currentTouch"
          :number="touch.index + 1"
          :edge="touch.side ? colors[touch.side] : null"
          :sub="touchDetail(touch)"
          @click="pickTouch(touch)"
        >
          <span class="replay-hit"
            ><i :style="{ background: `var(--hit-${touch.group})` }" />{{ touch.label
            }}<small v-if="touch.result" :class="{ 'is-lost': touch.result === '失敗' }">{{
              touch.result
            }}</small></span
          ><span class="replay-hit__who">{{ touchDetail(touch) }}</span>
          <template #trail
            ><time class="replay-hit__time">{{ formatClock(touch.seconds) }}</time></template
          >
        </UiRow>
        <UiState v-if="!touches.length" compact title="還沒有擊球紀錄" />
      </UiSheet>
    </template>
    <UiState
      v-else-if="error"
      kind="error"
      title="回合讀不到"
      line="會自動再試。"
      :error="error"
      :retrying="pending"
      @retry="retry"
      ><UiButton variant="secondary" :to="`/matches/${matchId}/live`">回比賽</UiButton></UiState
    >
    <UiState v-else title="找不到這個回合" line="它可能已經被重新標記。"
      ><UiButton :to="`/matches/${matchId}/live`">回比賽</UiButton></UiState
    >
  </section>
</template>

<style scoped>
.replay {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--bg);
}
.replay.is-large {
  position: fixed;
  inset: 0;
  z-index: 900;
  height: auto;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
    env(safe-area-inset-left);
}
.replay__top {
  min-height: min(110px, 30%);
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr) clamp(248px, 22%, 330px);
}
.replay__top.is-court {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.replay__media {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #000;
}
.replay__media video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  cursor: pointer;
  opacity: 0;
}
/* The last picture of the rally before must not stand under the name of the new one. */
.replay__media video.is-shown {
  opacity: 1;
}
.replay__overlay {
  position: absolute;
  pointer-events: none;
}
.replay__note,
.replay__wait {
  position: absolute;
  margin: 0;
  padding: 5px 10px;
  border-radius: var(--r1);
  background: #0b0d10cc;
  color: var(--text);
  font-size: var(--text-sm);
  pointer-events: none;
}
.replay__note {
  bottom: var(--s3);
  left: var(--s3);
}
/* A short wait is not worth a word. */
.replay__wait {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  animation: replay-late var(--t-base) 500ms ease-out both;
}
@keyframes replay-late {
  from {
    opacity: 0;
  }
}
.replay__play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 76px;
  height: 76px;
  display: grid;
  place-items: center;
  padding: 0 0 0 4px;
  border: 0;
  border-radius: 50%;
  background: #0b0d10d9;
  color: #fff;
  cursor: pointer;
  transform: translate(-50%, -50%);
  transition: transform var(--t-press) ease-out;
}
.replay__play:active {
  transform: translate(-50%, -50%) scale(0.95);
}
.replay__end {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s3);
  background: #0b0d1080;
}
.replay__court {
  border-left: 1px solid var(--line);
}
.replay__time {
  flex: none;
  padding-top: var(--s2);
}
.replay__controls {
  min-height: 60px;
  display: grid;
  flex: none;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s4);
  padding: 2px var(--s3) 6px;
}
.replay__group {
  display: flex;
  align-items: center;
  gap: 2px;
}
.replay__result {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0;
  font-size: var(--text-base);
  white-space: nowrap;
}
.replay__result i {
  width: 3px;
  height: 18px;
  flex: none;
}
.replay__result span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.replay__result small {
  margin-left: var(--s2);
  color: var(--text-2);
  font-size: var(--text-sm);
}
.replay__result b {
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
}
.replay__picker {
  flex: 0 1 auto;
  min-height: 48px;
  max-height: min(35dvh, 40%);
  overflow: auto;
  overscroll-behavior: contain;
}
.replay__highlight {
  min-width: var(--tap);
  padding-inline: var(--s1);
  gap: 0;
}
.replay__rate {
  min-width: 84px;
  padding-inline: 10px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.all-players {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  align-items: center;
  min-height: 42px;
  cursor: pointer;
  font-size: var(--text-sm);
}
.replay-hit {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: var(--weight-strong);
}
.replay-hit i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
.replay-hit small {
  color: var(--good);
  font-size: var(--text-sm);
}
.replay-hit small.is-lost {
  color: var(--bad);
}
.replay-hit__who {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.replay-hit__time {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
/* On a phone held sideways the court would be too small to read, so the picture gets its room. */
@media (max-height: 520px) {
  .replay__top {
    grid-template-columns: minmax(0, 1fr);
  }
  .replay__court {
    display: none;
  }
}
/* A phone held upright: the film as wide as the screen, and the court fills all that is left. */
@media (max-width: 760px) {
  .replay__top {
    display: contents;
  }
  .replay__media {
    flex: none;
    aspect-ratio: 16 / 9;
  }
  .replay__time {
    order: 1;
    padding: 0 var(--s3);
  }
  .replay__controls {
    order: 2;
    min-height: 0;
    grid-template-columns: auto auto;
    justify-content: space-between;
    gap: 0;
    padding: 0 var(--s1);
  }
  .replay__controls :deep(.ui-button--icon-lg) {
    width: 42px;
    height: var(--tap);
  }
  .replay__group {
    gap: 0;
  }
  .replay__rate {
    min-width: 44px;
    padding-inline: var(--s1);
  }
  .replay__rate :deep(svg),
  .replay__highlight span,
  .replay__controls > span {
    display: none;
  }
  .replay__result {
    grid-row: 2;
    grid-column: 1 / -1;
    min-height: 34px;
    padding: 0 var(--s2);
  }
  .replay__court {
    order: 3;
    min-height: 250px;
    flex: 1;
    border-top: 1px solid var(--line);
    border-left: 0;
  }
}
/* The film alone: the line of time and the buttons lie on it. */
.replay.cinema {
  position: fixed;
  z-index: var(--z-guard);
  inset: 0;
  overflow: hidden;
  background: #000;
}
.replay.cinema .replay__media {
  position: absolute;
  inset: 0;
  aspect-ratio: auto;
}
.replay.cinema :is(.replay__time, .replay__controls) {
  position: absolute;
  z-index: 3;
  right: 0;
  left: 0;
  transition: opacity var(--t-base) var(--ease-out);
}
.replay.cinema .replay__time {
  bottom: calc(50px + env(safe-area-inset-bottom));
  padding: 0 max(var(--s4), env(safe-area-inset-right)) 0 max(var(--s4), env(safe-area-inset-left));
  --bg: transparent;
}
.replay.cinema .replay__controls {
  bottom: 0;
  padding: 0 max(var(--s3), env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(var(--s3), env(safe-area-inset-left));
}
.replay.cinema::after {
  position: absolute;
  z-index: 2;
  right: 0;
  bottom: 0;
  left: 0;
  height: 150px;
  background: linear-gradient(transparent, #000000d9);
  content: '';
  pointer-events: none;
  transition: opacity var(--t-base) var(--ease-out);
}
.replay.quiet::after,
.replay.quiet :is(.replay__time, .replay__controls) {
  opacity: 0;
  pointer-events: none;
}
/* The page plays the film as large as the screen; a phone held upright is meant to be turned. */
@media (orientation: portrait) {
  .replay.cinema {
    inset: 0 auto auto 100%;
    width: 100dvh;
    height: 100vw;
    transform: rotate(90deg);
    transform-origin: 0 0;
  }
  .replay.cinema .replay__time {
    padding: 0 max(var(--s4), env(safe-area-inset-bottom)) 0
      max(var(--s4), env(safe-area-inset-top));
  }
  .replay.cinema .replay__controls {
    padding: 0 max(var(--s3), env(safe-area-inset-bottom)) var(--s1)
      max(var(--s3), env(safe-area-inset-top));
  }
}
.replay.cinema .replay__court {
  display: none;
}
</style>
