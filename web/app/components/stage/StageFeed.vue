<script setup lang="ts">
import type Hls from 'hls.js'
import { readonly } from 'vue'
import { emptyVideo } from '~/utils/media/emptyVideo'
import { bufferedAhead } from '~/utils/stage/stageClipReady'
import { createServerClock, liveDelay, type LiveDelay } from '~/utils/media/liveClock'
import { feedFacts } from '~/utils/stage/stageMeasure'

/** The live picture for viewers: always playing, always near the live edge, never giving up. */
const props = defineProps<{
  src: string
  /** The audience sees it now. */
  onAir: boolean
  /** The viewer may stop it and go back in time; then it does not run after the live edge. */
  dvr?: boolean
}>()
const emit = defineEmits<{ playing: [value: boolean]; delay: [value: LiveDelay | null] }>()

const BEHIND_S = 4
const TOO_FAR_BEHIND_S = 12
const CHECK_MS = 1_000
const STALLED_MS = 6_000
const RECONNECT_MS = 10_000
/** It normally holds about four seconds. Under the first figure it is about to stand still. */
const SHORT_S = 1.5
const ENOUGH_S = 2.5

const video = useTemplateRef<HTMLVideoElement>('video')
const lastFrame = useTemplateRef<HTMLCanvasElement>('lastFrame')
const playing = ref(false)
/** Not at the live edge, on purpose. */
const away = ref(false)
let hls: Hls | null = null
let timer: ReturnType<typeof setInterval> | undefined
let generation = 0
let lastTime = 0
let movedAt = 0
let connectedAt = 0
let short = false
let measureDelay: () => LiveDelay | null = () => null

watch(playing, value => emit('playing', value))

/** Reconnecting empties the video, so the last picture stays up until the stream is back. */
function keepLastFrame(element: HTMLVideoElement) {
  const canvas = lastFrame.value
  if (!canvas || element.readyState < 2 || !element.videoWidth) return
  canvas.width = element.videoWidth
  canvas.height = element.videoHeight
  canvas.getContext('2d')?.drawImage(element, 0, 0)
}

async function connect() {
  const element = video.value
  if (!element) return
  const current = ++generation
  connectedAt = Date.now()
  const { default: HlsRuntime } = await import('hls.js')
  if (current !== generation) return
  keepLastFrame(element)
  hls?.destroy()
  hls = null
  if (!HlsRuntime.isSupported()) {
    element.src = props.src
    return
  }
  hls = new HlsRuntime({
    lowLatencyMode: true,
    liveSyncDuration: BEHIND_S,
    liveMaxLatencyDuration: TOO_FAR_BEHIND_S,
    maxLiveSyncPlaybackRate: 1.1,
    backBufferLength: 10,
  })
  const rates: number[] = []
  hls.on(HlsRuntime.Events.FRAG_LOADED, (_event, { frag }) => {
    const { total } = frag.stats
    if (!total || !frag.duration) return
    rates.push((total * 8) / frag.duration / 1_000)
    if (rates.length > 5) rates.shift()
  })
  const running = hls
  const serverClock = createServerClock()
  hls.on(HlsRuntime.Events.LEVEL_LOADED, (_event, { stats, networkDetails }) => {
    const answer = networkDetails as XMLHttpRequest | Response | null
    const date =
      answer instanceof Response ? answer.headers.get('date') : answer?.getResponseHeader('date')
    serverClock.sample(date, performance.timeOrigin + stats.loading.first)
  })
  measureDelay = () =>
    liveDelay({
      playingDate: running.playingDate,
      now: performance.timeOrigin + performance.now(),
      offset: serverClock.offset(),
      ahead: bufferedAhead(element.buffered, element.currentTime),
    })
  feedFacts.set(element, () => ({
    bitrateKbps: rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null,
    downKbps: running.bandwidthEstimate ? running.bandwidthEstimate / 1_000 : null,
    // The way from the camera to the server cannot be measured here.
    delay: measureDelay(),
  }))
  hls.attachMedia(element)
  hls.loadSource(props.src)
}
function lineIsBack() {
  if (!playing.value) void connect()
}

/** Clips for later leave the line to the live picture while it runs dry. */
function shareLine(element: HTMLVideoElement) {
  const ahead = bufferedAhead(element.buffered, element.currentTime)
  short = props.onAir && lastTime > 0 && ahead < (short ? ENOUGH_S : SHORT_S)
  yieldToLive(short)
}

function check() {
  const element = video.value
  if (!element) return
  shareLine(element)
  emit('delay', playing.value ? measureDelay() : null)
  const now = Date.now()
  if (element.currentTime !== lastTime) {
    lastTime = element.currentTime
    movedAt = now
    playing.value = !element.paused
  }
  if (away.value) return
  if (element.paused && element.readyState >= 2) void element.play().catch(() => undefined)
  if (now - movedAt > STALLED_MS) playing.value = false
  if (now - movedAt > STALLED_MS && now - connectedAt > RECONNECT_MS) void connect()
}

function chase(on: boolean) {
  away.value = !on
  if (!hls) return
  hls.config.maxLiveSyncPlaybackRate = on ? 1.1 : 1
  hls.config.liveMaxLatencyDuration = on ? TOO_FAR_BEHIND_S : Number.MAX_SAFE_INTEGER
}
defineExpose({
  away: readonly(away),
  /** What can be watched, in seconds of the player, and the real time of the picture. */
  range() {
    const element = video.value
    if (!element?.seekable.length) return null
    return {
      start: element.seekable.start(0),
      end: hls?.liveSyncPosition ?? element.seekable.end(element.seekable.length - 1),
      at: element.currentTime,
      paused: element.paused,
      shownAt: hls?.playingDate?.getTime() ?? null,
    }
  },
  seek(at: number) {
    if (!props.dvr || !video.value) return
    chase(false)
    video.value.currentTime = at
    void video.value.play().catch(() => undefined)
  },
  toggle() {
    const element = video.value
    if (!props.dvr || !element) return
    if (element.paused) void element.play().catch(() => undefined)
    else {
      chase(false)
      element.pause()
    }
  },
  goLive() {
    chase(true)
    const element = video.value
    if (!element) return
    const { seekable } = element
    // Without hls.js the browser plays the stream itself and only knows how far it reaches.
    const edge =
      hls?.liveSyncPosition ??
      (!hls && seekable.length
        ? Math.max(
            seekable.start(seekable.length - 1),
            seekable.end(seekable.length - 1) - BEHIND_S,
          )
        : null)
    if (edge) element.currentTime = edge
    void element.play().catch(() => undefined)
  },
})
onMounted(() => {
  void connect()
  timer = setInterval(check, CHECK_MS)
  window.addEventListener('online', lineIsBack)
})
watch(
  () => props.src,
  () => void connect(),
)
onBeforeUnmount(() => {
  generation += 1
  clearInterval(timer)
  window.removeEventListener('online', lineIsBack)
  hls?.destroy()
  yieldToLive(false)
  if (video.value) emptyVideo(video.value)
})
</script>

<template>
  <div class="feed">
    <video ref="video" autoplay muted playsinline />
    <canvas v-show="!playing" ref="lastFrame" aria-hidden="true" />
  </div>
</template>

<style scoped>
.feed,
.feed video,
.feed canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.feed video,
.feed canvas {
  object-fit: var(--feed-fit, cover);
}
</style>
