<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageLayers, TeamColors } from '~/lib/stageLink'
import { setRate } from '~/utils/stageClipReady'

/** One rally of a match that is played back as if it were live. */
const props = defineProps<{
  url: string
  playing: boolean
  /** Another clip plays meanwhile, so this one is stored first. */
  early: boolean
  rate?: number
  overlay?: {
    rallyId: string
    match: CoachMatchState['match']
    analytics: CoachMatchAnalytics | null
    layers: StageLayers
    colors: TeamColors
    level: number
  } | null
}>()
const emit = defineEmits<{ ready: []; failed: []; over: [] }>()

const video = useTemplateRef<HTMLVideoElement>('video')
const clip = useStageVideo(
  () => video.value,
  () => props.url,
  { part: () => ({ from: 0, to: null }), stored: props.early },
)
watch(clip.state, state => {
  if (state === 'ready') emit('ready')
  else if (state === 'failed') emit('failed')
})
watch(
  [() => props.playing, video],
  ([playing, element]) => {
    if (playing) void element?.play().catch(() => undefined)
    else element?.pause()
  },
  { flush: 'post' },
)
watch([() => props.rate, video, clip.state], () => setRate(video.value, props.rate), {
  flush: 'post',
})
let done = false
function over() {
  if (done) return
  done = true
  emit('over')
}
function broken() {
  if (clip.state.value === 'loading') clip.onError()
  else over()
}
useStalledVideo(() => video.value, {
  playing: () => props.playing && clip.state.value === 'ready' && !done,
  patienceMs: 10_000,
  onStalled: over,
})
defineExpose({
  /** Says once more that it is over, when it has already ended. */
  goOn: () => done && emit('over'),
  /** The only clip of a match starts again. */
  restart: () => {
    done = false
    if (video.value) video.value.currentTime = 0
    void video.value?.play().catch(() => undefined)
  },
})
</script>

<template>
  <div class="live-clip">
    <video
      v-if="clip.src.value"
      ref="video"
      :src="clip.src.value"
      preload="auto"
      muted
      playsinline
      @ended="over"
      @error="broken"
    />
    <StageOverlay
      v-if="overlay"
      v-bind="overlay"
      :video="video"
      :wanted="clip.state.value === 'ready'"
    />
  </div>
</template>

<style scoped>
.live-clip,
.live-clip video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.live-clip video {
  object-fit: var(--feed-fit, cover);
}
</style>
