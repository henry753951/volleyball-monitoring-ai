<script setup lang="ts">
/** One rally of a match that is played back as if it were live. */
const props = defineProps<{
  url: string
  playing: boolean
  /** Another clip plays meanwhile, so this one is stored first. */
  early: boolean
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
  /** The only clip of a match starts again. */
  restart: () => {
    done = false
    if (video.value) video.value.currentTime = 0
    void video.value?.play().catch(() => undefined)
  },
})
</script>

<template>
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
</template>
