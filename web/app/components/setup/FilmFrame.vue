<script setup lang="ts">
/** One moment of a film that is still on this computer; the person looks for one that shows both teams. */
const props = defineProps<{ file: File }>()
defineEmits<{ replace: [] }>()
const video = useTemplateRef<HTMLVideoElement>('video')
const src = ref<string>()
const duration = ref(0)
const at = ref(0)
const unreadable = ref(false)
const START_S = 5
const STEP_S = 20

watch(
  () => props.file,
  (file, _before, onCleanup) => {
    const url = URL.createObjectURL(file)
    src.value = url
    unreadable.value = false
    duration.value = at.value = 0
    onCleanup(() => URL.revokeObjectURL(url))
  },
  { immediate: true },
)
function opened() {
  duration.value = video.value?.duration || 0
  at.value = Math.min(START_S, duration.value / 2)
}
watch(at, seconds => {
  if (video.value && duration.value) video.value.currentTime = seconds
})
const another = () => (at.value = (at.value + STEP_S) % Math.max(duration.value, 1))
const clock = (seconds: number) => {
  const whole = Math.floor(seconds)
  const minutes = String(Math.floor(whole / 60) % 60).padStart(2, '0')
  return `${Math.floor(whole / 3600)}:${minutes}:${String(whole % 60).padStart(2, '0')}`
}

defineExpose({
  /** The picture that is shown, small enough to keep. */
  snapshot(): string | null {
    const element = video.value
    if (!element || element.readyState < 2 || !element.videoWidth) return null
    const canvas = document.createElement('canvas')
    canvas.width = 1280
    canvas.height = Math.round((1280 * element.videoHeight) / element.videoWidth)
    canvas.getContext('2d')?.drawImage(element, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.75)
  },
})
</script>

<template>
  <div class="film">
    <div class="film__picture">
      <video
        ref="video"
        :src="src"
        muted
        playsinline
        preload="auto"
        aria-label="影片畫面"
        @loadedmetadata="opened"
        @error="unreadable = true"
      />
      <p v-if="unreadable">這台電腦播不出這個影片，還是可以上傳。</p>
      <slot />
    </div>
    <div v-if="duration" class="film__line">
      <input
        v-model.number="at"
        type="range"
        min="0"
        :max="duration"
        step="0.1"
        aria-label="影片的時間"
        :aria-valuetext="clock(at)"
      />
      <span>{{ clock(at) }}</span>
      <UiButton variant="ghost" @click="another">換一格</UiButton>
      <UiButton variant="ghost" @click="$emit('replace')">換影片</UiButton>
    </div>
    <div v-else class="film__line">
      <UiButton variant="ghost" @click="$emit('replace')">換影片</UiButton>
    </div>
  </div>
</template>

<style scoped>
.film__picture {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  width: 100%;
  max-height: var(--film-height, 60dvh);
  background: #000;
}
.film__picture video {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
}
.film__picture p {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  margin: 0;
  color: var(--text-2);
}
.film__line {
  display: flex;
  align-items: center;
  gap: var(--s1);
  min-height: var(--tap);
}
.film__line input {
  min-width: 0;
  height: var(--tap);
  flex: 1;
  margin: 0 var(--s2) 0 0;
  accent-color: var(--fill);
  cursor: pointer;
}
.film__line span {
  color: var(--text-2);
  font-family: var(--figures);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
</style>
