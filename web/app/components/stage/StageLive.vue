<script setup lang="ts">
import type { CoachMatchState, CoachRally } from '~/lib/coachDomain'
import type { CaptureSession } from '~/lib/coreDomain'
import {
  liveMediaBackend,
  omeLiveManifestUrl,
  type OmeLivePlaybackSource,
} from '~/lib/omeLivePlayback'
import { playableRallies, rallyClipUrl } from '~/utils/stagePresentation'

const props = defineProps<{ match: CoachMatchState['match'] }>()
/** Kept by the parent, so the match goes on where another scene interrupted it. */
const position = defineModel<number>('position', { default: 0 })
const emit = defineEmits<{ rally: [value: CoachRally | null]; live: [value: boolean] }>()

const config = useRuntimeConfig()
const endpoints = usePublicEndpoints()
const liveCapture = computed(
  () => props.match.captures.find(capture => capture.status.toLowerCase() === 'live') ?? null,
)
const session = shallowRef<CaptureSession | null>(null)
const failed = ref(false)

watch(
  () => liveCapture.value?.id ?? null,
  async id => {
    session.value = null
    failed.value = false
    if (!id) return
    try {
      session.value = await useCoreDomain().captureSession(id)
    } catch {
      failed.value = true
    }
  },
  { immediate: true },
)
const source = computed<OmeLivePlaybackSource | null>(() => {
  const capture = session.value
  if (
    failed.value ||
    !capture?.ingestPath ||
    liveMediaBackend(config.public.liveMediaBackend) !== 'ome_experiment'
  )
    return null
  return {
    backend: 'ome_llhls',
    captureSessionId: capture.id,
    manifestUrl: omeLiveManifestUrl(endpoints.liveHlsBaseUrl.value, capture.ingestPath),
    presentationAnchors: capture.livePresentationAnchors ?? [],
  }
})
watch(source, value => emit('live', Boolean(value)), { immediate: true })

/** Without a live picture the match plays back rally by rally, without the breaks. */
const reel = computed(() => playableRallies(props.match))
const current = computed(() => reel.value[position.value % Math.max(1, reel.value.length)] ?? null)
const clipUrl = computed(() => (current.value ? rallyClipUrl(current.value) : null))
watch([current, source], ([rally, live]) => emit('rally', live ? null : rally), { immediate: true })
function next() {
  position.value += 1
}
</script>

<template>
  <div class="live">
    <VideoOverlayPlayer
      v-if="source"
      class="live__player"
      :live-source="source"
      :controls="false"
      :analysis-data-enabled="false"
      @live-error="failed = true"
    />
    <video
      v-else-if="clipUrl"
      :key="clipUrl"
      :src="clipUrl"
      autoplay
      muted
      playsinline
      @ended="next"
      @error="next"
    />
    <p v-else>{{ liveCapture ? '正在連接直播' : '等待比賽畫面' }}</p>
  </div>
</template>

<style scoped>
.live,
.live__player,
.live video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.live video,
.live :deep(video) {
  object-fit: cover;
}
.live p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: #aeb9c7;
  font-size: 54px;
  font-weight: 600;
}
</style>
