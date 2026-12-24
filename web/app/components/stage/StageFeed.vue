<script setup lang="ts">
import type Hls from 'hls.js'

/** The live picture for viewers: always playing, always near the live edge, never giving up. */
const props = defineProps<{ src: string }>()
const emit = defineEmits<{ playing: [value: boolean] }>()

const BEHIND_S = 4
const TOO_FAR_BEHIND_S = 12
const CHECK_MS = 1_000
const STALLED_MS = 6_000
const RECONNECT_MS = 10_000

const video = useTemplateRef<HTMLVideoElement>('video')
const playing = ref(false)
let hls: Hls | null = null
let timer: ReturnType<typeof setInterval> | undefined
let generation = 0
let lastTime = 0
let movedAt = 0
let connectedAt = 0

watch(playing, value => emit('playing', value))

async function connect() {
  const element = video.value
  if (!element) return
  const current = ++generation
  connectedAt = Date.now()
  const { default: HlsRuntime } = await import('hls.js')
  if (current !== generation) return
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
  hls.attachMedia(element)
  hls.loadSource(props.src)
}

function check() {
  const element = video.value
  if (!element) return
  const now = Date.now()
  if (element.currentTime !== lastTime) {
    lastTime = element.currentTime
    movedAt = now
    playing.value = !element.paused
  }
  if (element.paused && element.readyState >= 2) void element.play().catch(() => undefined)
  if (now - movedAt > STALLED_MS) playing.value = false
  if (now - movedAt > STALLED_MS && now - connectedAt > RECONNECT_MS) void connect()
}

onMounted(() => {
  void connect()
  timer = setInterval(check, CHECK_MS)
})
watch(
  () => props.src,
  () => void connect(),
)
onBeforeUnmount(() => {
  generation += 1
  clearInterval(timer)
  hls?.destroy()
})
</script>

<template>
  <video ref="video" autoplay muted playsinline />
</template>
