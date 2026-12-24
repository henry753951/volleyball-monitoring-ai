<script setup lang="ts">
/** One stretch of a rally clip. It slows down around the hit that matters. */
const props = withDefaults(
  defineProps<{
    src: string
    from: number
    to: number
    hit?: number
    /** Loaded but standing still until it is on screen. */
    active?: boolean
    loop?: boolean
  }>(),
  { hit: undefined, active: true },
)
const emit = defineEmits<{ ready: []; done: [] }>()
const SLOW = 0.4
const SLOW_BEFORE_S = 0.3
const SLOW_AFTER_S = 0.45
const video = useTemplateRef<HTMLVideoElement>('video')
let frame = 0
let done = false

function play() {
  void video.value?.play().catch(() => undefined)
}
function start() {
  if (video.value) video.value.currentTime = props.from
}
function end() {
  if (props.loop) {
    start()
    play()
  } else if (!done) {
    done = true
    emit('done')
  }
}
function tick() {
  const element = video.value
  if (element && props.active && !element.seeking) {
    const at = element.currentTime
    const slow =
      props.hit !== undefined && at > props.hit - SLOW_BEFORE_S && at < props.hit + SLOW_AFTER_S
    element.playbackRate = slow ? SLOW : 1
    if (at >= props.to) end()
  }
  frame = requestAnimationFrame(tick)
}
useStalledVideo(() => video.value, {
  playing: () => props.active && !props.loop && !done,
  patienceMs: 7_000,
  onStalled: end,
})
watch(
  () => props.active,
  active => active && play(),
)
onMounted(() => (frame = requestAnimationFrame(tick)))
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <video
    ref="video"
    class="clip"
    :src="src"
    muted
    playsinline
    preload="auto"
    @loadedmetadata="start"
    @seeked.once="emit('ready')"
    @canplay="active && play()"
    @ended="end"
    @error="end"
  />
</template>

<style scoped>
.clip {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
