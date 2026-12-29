<script setup lang="ts">
import { computed, inject, provide } from 'vue'
import { provideStageScope } from '~/composables/stage/useStageLayout'
import { useStagePlaying } from '~/composables/stage/useStagePlaying'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { STAGE_PREVIEW_HIDDEN } from '~/lib/stage/stageLink'
import type { StageLayers, TeamColors } from '~/lib/stage/stageLink'
import { setRate } from '~/utils/stage/stageClipReady'

/** One rally of a match that is played back as if it were live. */
const props = defineProps<{
  url: string
  playing: boolean
  standby?: boolean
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
const emit = defineEmits<{ ready: []; failed: []; decided: []; over: [] }>()

// Keep the same warmed overlay through the swap. Off-air clips neither draw
// nor occupy the layout and gate used by the picture currently on screen.
provideStageScope()
const hidden = inject(STAGE_PREVIEW_HIDDEN, null)
provide(
  STAGE_PREVIEW_HIDDEN,
  computed(() => !!props.standby || !!hidden?.value),
)
const video = useTemplateRef<HTMLVideoElement>('video')
const canRun = useStagePlaying(() => props.playing)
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
  [canRun, video],
  ([playing, element]) => {
    if (playing && !paused.value && !done.value) void element?.play().catch(() => undefined)
    else element?.pause()
  },
  { flush: 'post' },
)
watch([() => props.rate, video, clip.state], () => setRate(video.value, props.rate), {
  flush: 'post',
})
/** Stopped by the director. */
const paused = ref(false)
const done = ref(false)
const gate = useStageGate()
let round = 0
async function over() {
  if (done.value) return
  done.value = true
  emit('decided')
  const mine = round
  if (!props.playing || (await gate.settled(() => mine === round))) emit('over')
}
function calm() {
  round += 1
}
onBeforeUnmount(calm)
function broken() {
  if (clip.state.value === 'loading') clip.onError()
  else over()
}
useStalledVideo(() => video.value, {
  playing: () => canRun.value && clip.state.value === 'ready' && !done.value && !paused.value,
  patienceMs: 10_000,
  onStalled: over,
})
const held = useTemplateRef<{ hold: (video: HTMLVideoElement | null) => void }>('held')
defineExpose({
  toggle: () => {
    paused.value = !paused.value
    if (paused.value) video.value?.pause()
    else if (canRun.value) void video.value?.play().catch(() => undefined)
  },
  seek: (at: number) => {
    if (!video.value) return
    calm()
    done.value = false
    held.value?.hold(video.value)
    video.value.currentTime = Math.max(0, Math.min(video.value.duration || at, at))
    if (canRun.value && !paused.value) void video.value.play().catch(() => undefined)
  },
  times: () => ({
    at: video.value?.currentTime ?? 0,
    duration: video.value?.duration || 0,
    paused: paused.value,
    ended: done.value,
  }),
  /** Says once more that it is over, when it has already ended. */
  goOn: () => done.value && emit('over'),
  /** The only clip of a match starts again. */
  restart: () => {
    calm()
    done.value = false
    paused.value = false
    held.value?.hold(video.value)
    if (video.value) video.value.currentTime = 0
    if (canRun.value) void video.value?.play().catch(() => undefined)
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
    <StageHeld ref="held" />
    <StageOverlay
      v-if="overlay"
      v-bind="overlay"
      :video="video"
      :over="done"
      :waiting="standby"
      :wanted="clip.state.value !== 'failed'"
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
