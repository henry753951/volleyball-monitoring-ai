<script setup lang="ts">
import { Maximize2, Minimize2, Pause, Play, RotateCcw, Route } from 'lucide-vue-next'
import type { CoachMatchState } from '~/lib/coachDomain'
import { HIGHLIGHT_RATE } from '~/utils/rallyHighlight'
import { motionEnabled } from '~/utils/motionLayers'
import { requestMediaPause, requestMediaPlay } from '~/utils/mediaPlaybackIntent'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/overlayFrameTimeline'
import { createReplayClock } from '~/utils/replayClock'
import { namedTracks, replayTouches, trackSides, type ReplayTouch } from '~/utils/replayTouches'
import { rallyClipUrl, sidesOf } from '~/utils/stagePresentation'
import { resolveVideoContentRect } from '~/utils/volleyballOverlayRenderer'

/** Plays one rally where it was picked, with its touches on the line below the picture. */
const props = defineProps<{
  match: CoachMatchState['match']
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
}>()
const emit = defineEmits<{ ended: []; playing: [value: boolean] }>()

const LEAD_S = 1
const STEP_S = 5
const RETRY_MS = [2_000, 4_000, 8_000, 15_000]
const RATES = ['0.25', '0.5', '1', '1.5', '2'].map(value => ({ value, label: value }))
const rallyId = computed(() => props.rallyId)
const listed = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const { replay } = useRallyReplay(rallyId)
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
const motionOpen = ref(false)
const rateOpen = ref(false)
watch(playing, value => emit('playing', value))

/* The AI layers, the same as in the full replay */
const { layers, set: setLayer } = useReplayLayers()
const highlightActive = ref(false)
const analysisId = computed(() => replay.value?.analysis?.id ?? null)
const frames = useAnalysisFrameChunks(
  analysisId,
  clock.frame,
  computed(() => Boolean(analysisId.value) && (layers.value.on || highlightActive.value)),
)
const touches = computed(() => replayTouches(replay.value))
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
  return swapped
    ? { left: kits.value.away, right: kits.value.home }
    : { left: kits.value.home, right: kits.value.away }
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
const saver = useDataSaver()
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
const reel = useRallyHighlight({
  video,
  run: analysisId,
  fps,
  clipTimeUs: () => frames.manifest.value?.frame_timing?.clip_time_us,
  clock,
  touches,
  playing,
  ended,
  rate,
  auto: () => motion.value.autoHighlight && !limited && !props.until,
  finish() {
    ended.value = true
    playing.value = waiting.value = false
    limited = false
    emit('ended')
  },
})
const { highlight, available } = reel
watch(
  () => !!highlight.value,
  active => {
    highlightActive.value = active
  },
)
const motionVisible = computed(
  () => !!highlight.value || (layers.value.on && motionEnabled(motion.value)),
)
const wholeCourt = computed(
  () => !highlight.value && (!layers.value.on || motion.value.view === 'video'),
)
const loadMotion = computed(
  () => motionVisible.value || (motion.value.autoHighlight && !saver.active.value && !props.until),
)
watch(loadMotion, load => {
  if (!load) reel.ready([])
})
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

async function play() {
  const element = video.value
  if (!element) return
  if (element.ended || ended.value) element.currentTime = 0
  await requestMediaPlay(element).catch(() => undefined)
}
function toggle() {
  if (reel.toggleImpact()) return
  if (video.value?.paused === false) requestMediaPause(video.value)
  else void play()
}
function seek(seconds: number) {
  const element = video.value
  if (!element?.readyState || !Number.isFinite(seconds)) return
  reel.cancel()
  element.currentTime = Math.max(0, Math.min(length.value || seconds, seconds))
  showFrame(element.currentTime)
}
function pick(touch: ReplayTouch) {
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

const large = ref(false)
async function toggleLarge() {
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => undefined)
  if (root.value?.requestFullscreen) await root.value.requestFullscreen().catch(() => undefined)
  else
    (
      video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    )?.webkitEnterFullscreen?.()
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
})
defineExpose({ toggle, step: (by: -1 | 1) => seek(clock.seconds.value + by * STEP_S), toggleLarge })
</script>

<template>
  <section ref="root" class="player surface-dark" aria-label="回合影片">
    <div ref="media" class="player__media">
      <video
        ref="video"
        :class="{ shown }"
        :src="source"
        playsinline
        preload="auto"
        aria-label="這一球的影片"
        @click="toggle"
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
          v-show="!highlight"
          :clock="clock"
          :chunk="frames.currentChunk.value"
          :layers="layers"
          :touches="touches"
          :sides="sides"
          :named="named"
          :colors="colors"
          :fps="fps"
        />
        <MotionLayer
          v-if="loadMotion"
          v-show="motionVisible"
          :highlight="highlight"
          @ready="reel.ready"
          scope="coach"
          :run-id="analysisId"
          :frame="clock.frame.value"
          :hits="touches"
          :video="video"
          :show-ball="layers.ball"
          :chunk="frames.currentChunk.value"
          :kits="colors"
          :focus="focus ? named.keys().next().value : null"
        />
      </div>
      <div v-if="sideNames && shown && wholeCourt" class="player__sides" :style="place">
        <SideNames :left="sideNames.left" :right="sideNames.right" />
      </div>
      <div v-if="$slots.corner && !highlight" class="player__corner"><slot name="corner" /></div>
      <p v-if="failed && !shown" class="player__word" role="status">影片暫時讀不到，會自動再試</p>
      <p v-else-if="waiting || !shown" class="player__word late" role="status">影片載入中</p>
      <button
        v-else-if="!playing && !motionVisible"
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
      @seek="((limited = false), seek($event))"
      @pick="pick"
    />
    <div class="player__bar" role="group" aria-label="播放控制">
      <UiIconButton variant="primary" :label="playing ? '暫停' : '播放'" @click="toggle"
        ><Pause v-if="playing" :size="20" fill="currentColor" /><Play
          v-else
          :size="20"
          fill="currentColor"
      /></UiIconButton>
      <slot name="bar" />
      <UiButton
        v-if="highlight || (available && loadMotion && !until)"
        class="player__highlight"
        :variant="highlight ? 'secondary' : 'ghost'"
        :aria-label="highlight ? '跳過精華' : '重看精華'"
        @click="highlight ? reel.skip() : reel.replayHighlight()"
      >
        {{ highlight ? '跳過' : '精華' }}
      </UiButton>
      <span class="player__space" />
      <label class="player__ai"
        ><span>AI 圖層</span
        ><UiSwitch
          :model-value="layers.on"
          aria-label="AI 圖層"
          @update:model-value="setLayer('on', $event)"
      /></label>
      <UiPopover
        v-if="analysisId"
        v-model:open="motionOpen"
        side="top"
        align="end"
        aria-label="球員動作"
      >
        <template #trigger
          ><UiButton variant="ghost" aria-label="球員動作">動作</UiButton></template
        >
        <div class="motion-menu">
          <MotionControls scope="coach" @activate="setLayer('on', true)" />
        </div>
      </UiPopover>
      <UiPopover v-model:open="rateOpen" side="top" align="end" aria-label="播放速度">
        <template #trigger
          ><UiButton
            variant="ghost"
            class="player__rate"
            :disabled="!!highlight"
            aria-label="播放速度"
            >{{ highlight ? HIGHLIGHT_RATE : rate }}×</UiButton
          ></template
        >
        <UiTabs v-model="rate" :options="RATES" aria-label="播放速度" />
      </UiPopover>
      <UiButton
        variant="ghost"
        class="player__deep"
        :to="{ path: `/matches/${match.id}/replay/${rallyId}`, query: { from } }"
        title="球場球路、3D 和每次擊球"
        ><Route :size="18" /><span>球路分析</span></UiButton
      >
      <UiIconButton :label="large ? '離開全螢幕' : '全螢幕'" @click="toggleLarge"
        ><Minimize2 v-if="large" :size="19" /><Maximize2 v-else :size="19"
      /></UiIconButton>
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
  background: var(--bg);
}
.player__media {
  position: relative;
  min-height: 0;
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
.motion-menu {
  width: min(342px, 76vw);
  max-height: 62dvh;
  overflow: auto;
}
.player__highlight {
  min-width: var(--tap);
  padding-inline: var(--s1);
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
}
.player__space {
  flex: 1;
}
.player__ai {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: 0 var(--s2);
  font-size: var(--text-md);
  white-space: nowrap;
  cursor: pointer;
}
.player__rate {
  min-width: 58px;
  font-variant-numeric: tabular-nums;
}
@container (max-width: 760px) {
  .player__deep span {
    display: none;
  }
}
@container (max-width: 500px) {
  .player__ai span {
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
  .player__ai {
    padding: 0;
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
