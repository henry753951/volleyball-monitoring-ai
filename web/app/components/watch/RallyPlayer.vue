<script setup lang="ts">
import { useCinema } from '~/composables/replay/useCinema'
import { usePhone } from '~/composables/app/usePhone'
import { pointFocus } from '~/utils/replay/pointPlay'
import { Maximize2, Minimize2, Pause, Play, RotateCcw, Route } from 'lucide-vue-next'
import type { CoachMatchState, CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { requestMediaPause } from '~/utils/media/mediaPlaybackIntent'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/media/overlayFrameTimeline'
import { emptyVideo } from '~/utils/media/emptyVideo'
import { createReplayClock } from '~/utils/replay/replayClock'
import {
  namedTracks,
  replayTouches,
  trackSides,
  type ReplayTouch,
} from '~/utils/replay/replayTouches'
import { hallShow } from '~/utils/stage/hallShow'
import { hallSigns } from '~/utils/stage/hallSigns'
import { ballRoute } from '~/utils/stage/stageBallRoute'
import { rallyClipUrl, rallyEdition, sidesOf } from '~/utils/stage/stagePresentation'
import { resolveVideoContentRect } from '~/utils/media/videoContentRect'

/** Plays one rally where it was picked, with its touches on the line below the picture. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics?: CoachMatchAnalytics | null
  rallyId: string
  /** Starts at this second instead of the beginning. */
  at?: number | null
  /** Stops here, for one hit out of a rally. A touch on the line plays on. */
  until?: number | null
  /** A new number plays again, also for the same rally. */
  asked?: number
  /** Only this player gets a name in the picture. */
  focus?: string | null
  /** Which page the full analysis returns to. */
  from: string
  /** The film and its line alone, inside a window that asks something about them. */
  bare?: boolean
}>()
const emit = defineEmits<{ ended: []; playing: [value: boolean]; touch: [touch: ReplayTouch] }>()

const LEAD_S = 1
const STEP_S = 5
const RETRY_MS = [2_000, 4_000, 8_000, 15_000]
const RATES = ['0.25', '0.5', '1', '1.5', '2'].map(value => ({ value, label: value }))
const rallyId = computed(() => props.rallyId)
const listed = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const { replay } = useRallyReplay(rallyId, () => rallyEdition(listed.value))
/** The clip is known from the match, so the picture does not wait for the analysis. */
const clip = useClipSource(() => (listed.value ? rallyClipUrl(listed.value) : null))
const source = computed(() => (clip.src.value ? `${clip.src.value}#t=0.001` : undefined))

const root = useTemplateRef<HTMLElement>('root')
const video = useTemplateRef<HTMLVideoElement>('video')
const media = useTemplateRef<HTMLElement>('media')
const clock = createReplayClock()
const playing = ref(false)
const shown = ref(false)
const ended = ref(false)
const waiting = ref(false)
const failed = ref(false)
const length = ref(0)
const videoSize = shallowRef({ width: 0, height: 0 })
const mediaSize = shallowRef({ width: 0, height: 0 })
const rate = useState('replay-rate', () => '1')
const rateOpen = ref(false)
watch(playing, value => emit('playing', value))

/* The AI layers, the same as in the full replay */
const { layers, apply: applyLayers } = useReplayLayers()
const analysisId = computed(() => replay.value?.analysis?.id ?? null)
const frames = useAnalysisFrameChunks(
  analysisId,
  clock.frame,
  computed(() => Boolean(analysisId.value) && layers.value.on),
)
const touches = computed(() => replayTouches(replay.value))
const route3d = computed(() => ballRoute(replay.value))
const sides = computed(() => trackSides(replay.value))
const named = computed(() => {
  const all = namedTracks(replay.value)
  if (!props.focus) return all
  const own = new Set(
    (replay.value?.analysis?.tracks ?? [])
      .filter(track => track.identity?.roster_entry_id === props.focus)
      .map(track => track.track_id),
  )
  return new Map([...all].filter(([track]) => own.has(track)))
})
const kits = matchKits
const colors = computed(() => {
  const swapped = replay.value?.rally.right_team.id === props.match.teams[0]?.id
  const own = swapped
    ? { left: kits.value.away, right: kits.value.home }
    : { left: kits.value.home, right: kits.value.away }
  return {
    ...own,
    signs: hallSigns(props.match, listed.value),
    show: hallShow(replay.value, route3d.value, fps.value),
  }
})
const sideNames = computed(() => sidesOf(props.match, listed.value))
const fps = computed(() => {
  const value = replay.value?.clip?.fps
  return value?.num ? value.num / value.den : 60
})
const place = computed(() => {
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

/* The picture that is on screen, not the clock of the player: the layers must not trail behind */
function showFrame(seconds: number) {
  const timing = frames.manifest.value?.frame_timing
  const us = String(Math.max(0, Math.round(seconds * 1_000_000)))
  const speed = replay.value?.clip?.fps
  clock.seconds.value = seconds
  if (timing)
    clock.frame.value = resolveFrameFromTimeline(us, timing.clip_time_us, timing.clip_end_time_us)
  else if (speed?.num)
    clock.frame.value = resolveFrameFromRate(us, speed, String(Number.MAX_SAFE_INTEGER))
}
/** Only after a pick: whoever moves on the line wants to see more. */
let limited = false
function stopHere(seconds: number) {
  if (!limited || !props.until || seconds < props.until) return
  limited = false
  video.value?.pause()
  emit('ended')
}
function onTime() {
  if (callback || !video.value) return
  showFrame(video.value.currentTime)
  if (!video.value.paused) stopHere(video.value.currentTime)
}
const motion = useMotionSettings('coach')
function finish() {
  if (ended.value) return
  ended.value = true
  playing.value = waiting.value = false
  limited = false
  emit('ended')
}
const pointHit = computed(() => pointFocus(props.analytics ?? null, listed.value, props.focus))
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
  decided: () => !!listed.value?.scoring_team_id,
  video,
  duration: length,
  showFrame,
  run: analysisId,
  fps,
  clipTimeUs: () => frames.manifest.value?.frame_timing?.clip_time_us,
  chunk: frames.currentChunk,
  route: route3d,
  kits: colors,
  layers,
  motion,
  focus: () => (props.focus ? named.value.keys().next().value : null),
  singleTouch: () => !!props.until,
  clock,
  touches,
  playing,
  ended,
  rate,
  finish,
})
const { highlight, available } = reel
let callback = 0
function follow(element: HTMLVideoElement) {
  if (typeof element.requestVideoFrameCallback !== 'function') return
  callback = element.requestVideoFrameCallback((_now, metadata) => {
    if (element.readyState >= 2)
      showFrame(element.paused ? element.currentTime : metadata.mediaTime)
    if (!element.paused) stopHere(metadata.mediaTime)
    follow(element)
  })
}
watch(video, (element, before) => {
  if (before && callback) before.cancelVideoFrameCallback(callback)
  callback = 0
  if (element) follow(element)
})
watch(frames.manifest, () => video.value && showFrame(video.value.currentTime))
watch(rate, value => {
  if (video.value && !highlight.value) video.value.playbackRate = Number(value)
  rateOpen.value = false
})

function toggle() {
  if (reel.toggleImpact()) return
  if (video.value?.paused === false) requestMediaPause(video.value)
  else void play()
}
function pick(touch: ReplayTouch) {
  emit('touch', touch)
  limited = false
  seek(touch.seconds - LEAD_S)
  void play()
}
/** Pressed before the clip was there. */
let wanted = false
let failures = 0
let timer: ReturnType<typeof setTimeout> | undefined
watch(rallyId, () => {
  reel.cancel()
  reel.ready([])
  clearTimeout(timer)
  failures = 0
  shown.value = ended.value = failed.value = waiting.value = playing.value = false
  length.value = 0
  clock.seconds.value = 0
  clock.frame.value = 0
})
/** From the chosen moment, with a little before it. */
function begin() {
  reel.cancel()
  if (props.at !== null && props.at !== undefined) seek(props.at - LEAD_S)
  else if (ended.value || clock.seconds.value > 0.1) seek(0)
  limited = Boolean(props.until)
  void play()
}
watch(
  () => props.asked,
  value => {
    if (!value) return
    if (video.value?.readyState && shown.value) begin()
    else wanted = true
  },
  // After the change of the rally has put everything back.
  { flush: 'post', immediate: true },
)
function onMetadata() {
  const element = video.value
  if (!element) return
  element.playbackRate = Number(rate.value)
  length.value = Number.isFinite(element.duration) ? element.duration : 0
  videoSize.value = { width: element.videoWidth, height: element.videoHeight }
  if (wanted) begin()
  wanted = false
}
function onError() {
  reel.skip()
  if (!clip.src.value) return
  if (clip.onDevice.value) return clip.reload()
  failed.value = true
  timer = setTimeout(
    () => {
      clip.reload()
      video.value?.load()
    },
    RETRY_MS[Math.min(failures, RETRY_MS.length - 1)],
  )
  failures += 1
}

const phone = usePhone()
const large = ref(false)
const {
  cinema: alone,
  spread,
  quiet,
  tap,
  call,
} = useCinema(
  () => playing.value,
  () => toggle(),
)
const cinema = computed(() => alone.value && !props.bare)
async function toggleLarge() {
  if (spread.value) return void (spread.value = false)
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => undefined)
  if (root.value?.requestFullscreen) await root.value.requestFullscreen().catch(() => undefined)
  else spread.value = true
}
const onLarge = () => (large.value = document.fullscreenElement === root.value)
let observer: ResizeObserver | null = null
watch(media, element => {
  observer?.disconnect()
  if (!element) return
  mediaSize.value = { width: element.clientWidth, height: element.clientHeight }
  observer = new ResizeObserver(
    ([entry]) =>
      entry &&
      (mediaSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }),
  )
  observer.observe(element)
})
onMounted(() => document.addEventListener('fullscreenchange', onLarge))
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onLarge)
  observer?.disconnect()
  clearTimeout(timer)
  if (video.value && callback) video.value.cancelVideoFrameCallback(callback)
  if (video.value) emptyVideo(video.value)
})
defineExpose({ toggle, step: (by: -1 | 1) => seek(clock.seconds.value + by * STEP_S), toggleLarge })
</script>

<template>
  <section
    ref="root"
    class="player surface-dark"
    :class="{ cinema, quiet: cinema && quiet, phone: phone && !bare && !cinema }"
    aria-label="回合影片"
  >
    <div ref="media" :aria-busy="waiting || !shown" class="player__media">
      <video
        ref="video"
        :class="{ shown }"
        :src="source"
        playsinline
        preload="auto"
        aria-label="這一球的影片"
        @click="tap"
        @loadedmetadata="onMetadata"
        @loadeddata="((shown = true), (failed = false))"
        @timeupdate="onTime"
        @play="((playing = true), (ended = false))"
        @pause="reel.onPause"
        @playing="waiting = false"
        @waiting="waiting = true"
        @canplay="waiting = false"
        @seeking="ended = false"
        @seeked="video && showFrame(video.currentTime)"
        @ended="reel.onEnded"
        @error="onError"
      />
      <div v-if="replay?.analysis && shown" class="player__layers" :style="place">
        <ReplayOverlay
          v-if="wholeCourt && layers.on"
          :key="analysisId ?? undefined"
          :clock="clock"
          :chunk="frames.currentChunk.value"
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
          :nearby="frames.nearby?.value"
        />
      </div>
      <CoachPointResult
        v-if="(highlight || reel.resultVisible.value) && listed"
        :match="match"
        :analytics="analytics ?? null"
        :over="reel.resultVisible.value"
        :rally="listed"
        :style="place"
      />
      <div
        v-if="sideNames && shown && wholeCourt && !reel.resultVisible.value"
        class="player__sides"
        :style="place"
      >
        <MatchSideNames :left="sideNames.left" :right="sideNames.right" />
      </div>
      <div v-if="$slots.corner && !motionVisible" class="player__corner">
        <slot name="corner" />
      </div>
      <p v-if="failed && !shown" class="player__word" role="status">影片暫時讀不到，會自動再試</p>
      <p v-else-if="!shown || (waiting && !motionVisible)" class="player__word late" role="status">
        影片載入中
      </p>
      <button
        v-else-if="!playing && showCentrePlay && !reel.resultVisible.value"
        type="button"
        class="player__play"
        :aria-label="ended ? '重播' : '播放'"
        @click="play"
      >
        <RotateCcw v-if="ended" :size="28" /><Play v-else :size="30" fill="currentColor" />
      </button>
    </div>
    <ReplayTimeline
      class="player__line"
      :clock="clock"
      :duration="length || Number(replay?.clip?.duration_us ?? 0) / 1_000_000"
      :touches="touches"
      @seek="((limited = false), call(), seek($event))"
      @pick="pick"
    />
    <div class="player__bar" role="group" aria-label="播放控制">
      <UiIconButton
        variant="primary"
        :label="ended ? '重播' : playing ? '暫停' : '播放'"
        @click="toggle"
        ><RotateCcw v-if="ended" :size="20" /><Pause
          v-else-if="playing"
          :size="20"
          fill="currentColor" /><Play v-else :size="20" fill="currentColor"
      /></UiIconButton>
      <slot name="bar" />
      <slot v-if="motionVisible" name="corner" />
      <UiButton
        v-if="highlight || available"
        class="player__highlight"
        :variant="highlight ? 'secondary' : 'ghost'"
        :aria-label="highlight ? '跳過精彩重播' : '精彩重播'"
        @click="highlight ? reel.skip() : reel.replayHighlight()"
      >
        <template v-if="highlight">跳過</template>
        <template v-else><span>精彩</span>重播</template>
      </UiButton>
      <span class="player__space" />
      <UiPopover v-model:open="rateOpen" side="top" align="end" aria-label="播放速度">
        <template #trigger
          ><UiButton
            variant="ghost"
            class="player__rate"
            :disabled="!!highlight"
            aria-label="播放速度"
            >{{ highlight ? reel.highlightRate : rate }}×</UiButton
          ></template
        >
        <UiTabs v-model="rate" :options="RATES" aria-label="播放速度" />
      </UiPopover>
      <UiButton
        v-if="!bare"
        variant="ghost"
        class="player__deep"
        :to="{ path: `/matches/${match.id}/replay/${rallyId}`, query: { from } }"
        title="球場球路、3D 和每次擊球"
        ><Route :size="18" /><span>球路分析</span></UiButton
      >
      <ReplayLayerPicker
        v-if="phone && !bare && !cinema"
        v-model:motion="motion"
        v-bind="pickerProps"
        compact
        @apply="applyLayers"
        ><template #scene><slot name="settings" /></template
      ></ReplayLayerPicker>
      <UiIconButton :label="large || spread ? '離開全螢幕' : '全螢幕'" @click="toggleLarge"
        ><Minimize2 v-if="large || spread" :size="19" /><Maximize2 v-else :size="19"
      /></UiIconButton>
    </div>
    <div
      v-if="!bare && !phone && !cinema"
      class="player__picker"
      @keydown.left.stop
      @keydown.right.stop
      @keydown.up.stop
      @keydown.down.stop
    >
      <ReplayLayerPicker v-model:motion="motion" v-bind="pickerProps" @apply="applyLayers" />
    </div>
  </section>
</template>

<style scoped>
.player {
  container-type: inline-size;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--bg);
}
.player__media {
  position: relative;
  min-height: min(110px, 30%);
  flex: 1;
  overflow: hidden;
  background: #000;
}
.player video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  cursor: pointer;
  opacity: 0;
}
.player video.shown {
  opacity: 1;
}
.player__layers {
  position: absolute;
  pointer-events: none;
}
.player__sides {
  position: absolute;
  pointer-events: none;
}
/* There the buttons lie. */
.cinema:not(.quiet) .player__sides {
  display: none;
}
.player__corner {
  position: absolute;
  top: var(--s3);
  left: var(--s3);
}
.player__word {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: 0;
  padding: 5px 10px;
  border-radius: var(--r1);
  background: #0b0d10cc;
  font-size: var(--text-sm);
  pointer-events: none;
  transform: translate(-50%, -50%);
}
/* A short wait is not worth a word. */
.player__word.late {
  animation: player-late var(--t-base) 500ms ease-out both;
}
@keyframes player-late {
  from {
    opacity: 0;
  }
}
.player__play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 72px;
  height: 72px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #0b0d10d9;
  color: #fff;
  cursor: pointer;
  transform: translate(-50%, -50%);
}
.player__line {
  flex: none;
  padding-top: var(--s1);
}
.player__bar {
  min-height: 52px;
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--s1);
  padding: 0 var(--s3) var(--s1);
  overflow-x: auto;
}
.player__space {
  flex: 1;
}
.player__picker {
  flex: 0 1 auto;
  min-height: 48px;
  max-height: min(35dvh, 40%);
  overflow: auto;
  overscroll-behavior: contain;
}
.player__highlight {
  min-width: var(--tap);
  padding-inline: var(--s1);
  gap: 0;
}
.player__rate {
  min-width: 58px;
  font-variant-numeric: tabular-nums;
}
/* On a phone the film has the whole width and its own shape, whatever stands below. */
.player.phone {
  overflow: visible;
}
.player.phone .player__media {
  flex: none;
  aspect-ratio: 16 / 9;
}
.player.phone .player__line {
  padding: 0 var(--s3);
}
/* The film alone: the line of time and the buttons lie on it. */
.player.cinema {
  position: fixed;
  z-index: var(--z-guard);
  inset: 0;
  overflow: hidden;
  background: #000;
}
.player.cinema .player__media {
  position: absolute;
  inset: 0;
  aspect-ratio: auto;
}
.player.cinema :is(.player__line, .player__bar) {
  position: absolute;
  z-index: 3;
  right: 0;
  left: 0;
  transition: opacity var(--t-base) var(--ease-out);
}
.player.cinema .player__line {
  bottom: calc(50px + env(safe-area-inset-bottom));
  padding: 0 max(var(--s4), env(safe-area-inset-right)) 0 max(var(--s4), env(safe-area-inset-left));
  --bg: transparent;
}
.player.cinema .player__bar {
  bottom: 0;
  padding: 0 max(var(--s3), env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(var(--s3), env(safe-area-inset-left));
}
.player.cinema::after {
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
.player.quiet::after,
.player.quiet :is(.player__line, .player__bar) {
  opacity: 0;
  pointer-events: none;
}
/* The page plays the film as large as the screen; a phone held upright is meant to be turned. */
@media (orientation: portrait) {
  .player.cinema {
    inset: 0 auto auto 100%;
    width: 100dvh;
    height: 100vw;
    transform: rotate(90deg);
    transform-origin: 0 0;
  }
  .player.cinema .player__line {
    padding: 0 max(var(--s4), env(safe-area-inset-bottom)) 0
      max(var(--s4), env(safe-area-inset-top));
  }
  .player.cinema .player__bar {
    padding: 0 max(var(--s3), env(safe-area-inset-bottom)) var(--s1)
      max(var(--s3), env(safe-area-inset-top));
  }
}
@container (max-width: 760px) {
  .player__highlight span,
  .player__deep span {
    display: none;
  }
}
/* Beside a court on a small screen every button still has to fit in one row. */
@container (max-width: 410px) {
  .player__bar {
    gap: 0;
    padding-inline: var(--s1);
  }
  .player__bar :deep(.ui-button--icon:not(.ui-button--primary)) {
    width: 40px;
  }
  .player__rate {
    min-width: 40px;
    padding-inline: 4px;
  }
  .player__deep {
    padding-inline: 10px;
  }
}
</style>
