<script setup lang="ts">
import type { CoachMatchState, CoachRally } from '~/lib/coachDomain'
import { omeLiveManifestUrl } from '~/lib/omeLivePlayback'
import { liveCaptureId, playableRallies, rallyClipUrl } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  /** Another scene covers the replayed match; a live source keeps running. */
  paused?: boolean
}>()
/** Kept by the parent, so the match goes on where another scene interrupted it. */
const position = defineModel<number>('position', { default: 0 })
const emit = defineEmits<{ rally: [value: CoachRally | null]; live: [value: boolean] }>()

const RETRY_MS = 5_000
const CLIP_RETRY_MS = 1_000
const CLIP_RETRY_MAX_MS = 15_000
const endpoints = usePublicEndpoints()
const captureId = computed(() => liveCaptureId(props.match))
const manifestUrl = ref<string | null>(null)
const playing = ref(false)
const played = ref(false)
let retry: ReturnType<typeof setTimeout> | undefined

async function open(id: string) {
  const session = await useCoreDomain()
    .captureSession(id)
    .catch(() => null)
  if (id !== captureId.value) return
  if (session?.ingestPath)
    manifestUrl.value = omeLiveManifestUrl(endpoints.liveHlsBaseUrl.value, session.ingestPath)
  else retry = setTimeout(() => void open(id), RETRY_MS)
}
watch(
  captureId,
  id => {
    clearTimeout(retry)
    manifestUrl.value = null
    playing.value = false
    played.value = false
    if (id && import.meta.client) void open(id)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(retry))
function onPlaying(value: boolean) {
  playing.value = value
  if (value) played.value = true
}
watch(playing, value => emit('live', value), { immediate: true })

/** Without a live source the match plays back rally by rally, without the breaks. */
const reel = computed(() => (captureId.value ? [] : playableRallies(props.match)))
const current = computed(() => reel.value[position.value % Math.max(1, reel.value.length)] ?? null)
const clipUrl = computed(() => (current.value ? rallyClipUrl(current.value) : null))
watch(current, rally => emit('rally', rally), { immediate: true })
function next() {
  position.value += 1
}
/** Clips that cannot be loaded are skipped slowly, so a bad network is not flooded with requests. */
let failures = 0
let skip: ReturnType<typeof setTimeout> | undefined
function skipFailed() {
  clearTimeout(skip)
  skip = setTimeout(next, Math.min(CLIP_RETRY_MAX_MS, CLIP_RETRY_MS * 2 ** failures))
  failures += 1
}
function clipPlaying() {
  failures = 0
}
onBeforeUnmount(() => clearTimeout(skip))
const clip = useTemplateRef<HTMLVideoElement>('clip')
watch(
  () => props.paused,
  paused => {
    if (paused) clip.value?.pause()
    else void clip.value?.play().catch(() => undefined)
  },
)
</script>

<template>
  <div class="live">
    <template v-if="captureId">
      <StageFeed v-if="manifestUrl" :src="manifestUrl" @playing="onPlaying" />
      <p v-if="!played">正在連接直播</p>
      <p v-else-if="!playing" class="live__lost" role="status">直播訊號中斷，正在重新連接</p>
    </template>
    <video
      v-else-if="clipUrl"
      ref="clip"
      :key="clipUrl"
      :src="clipUrl"
      :autoplay="!paused"
      muted
      playsinline
      @ended="next"
      @playing="clipPlaying"
      @error="skipFailed"
    />
    <p v-else>等待比賽畫面</p>
  </div>
</template>

<style scoped>
.live,
.live video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.live video {
  object-fit: cover;
}
.live p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--chalk, #f6f8f4);
  font-size: 54px;
  font-weight: 600;
}
.live .live__lost {
  inset: auto 0 64px;
  justify-self: center;
  width: fit-content;
  margin: 0 auto;
  padding: 14px 32px;
  background: #0a1f22;
  font-size: 34px;
}
</style>
