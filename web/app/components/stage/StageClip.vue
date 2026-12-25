<script setup lang="ts">
import type { StageClipState, StageFocus, StageLayers, TeamColors } from '~/lib/stageLink'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'

/** One stretch of a rally clip. It slows down around the hit that matters. */
const props = withDefaults(
  defineProps<{
    src: string
    from: number
    to: number
    hit?: number
    /** When the point is over, in seconds; without it the clip never says so. */
    decidedAt?: number
    /** Loaded but standing still until it is on screen. */
    active?: boolean
    loop?: boolean
    /** Stored as a whole before it is played. */
    stored?: boolean
    /** Another window loads it. */
    wait?: boolean
    /** For the AI layers of this rally. */
    overlay?: {
      rallyId: string
      match: CoachMatchState['match']
      analytics: CoachMatchAnalytics | null
      layers: StageLayers
      colors: TeamColors
      level: number
      only?: StageFocus | null
    } | null
  }>(),
  { hit: undefined, decidedAt: undefined, active: true, overlay: null },
)
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  /** The hit that matters has been seen. */
  decided: []
  done: []
}>()
const SLOW = 0.4
const SLOW_BEFORE_S = 0.3
const SLOW_AFTER_S = 0.45
/** The ball needs a moment to come down before the score may tell. */
const DECIDED_AFTER_S = 0.4
const video = useTemplateRef<HTMLVideoElement>('video')
const clip = useStageVideo(
  () => video.value,
  () => props.src,
  {
    part: () => ({ from: props.from, to: props.to }),
    stored: props.stored,
    wait: () => props.wait,
  },
)
let frame = 0
let done = false
let decided = false

watch(clip.state, value => emit('state', value), { immediate: true })
watch(clip.progress, value => emit('progress', value))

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
  frame = 0
  if (!props.active) return
  const element = video.value
  if (element && !element.seeking) {
    const at = element.currentTime
    const slow =
      props.hit !== undefined && at > props.hit - SLOW_BEFORE_S && at < props.hit + SLOW_AFTER_S
    const rate = slow ? SLOW : 1
    if (element.playbackRate !== rate) element.playbackRate = rate
    if (!decided && props.decidedAt !== undefined && at >= props.decidedAt + DECIDED_AFTER_S) {
      decided = true
      emit('decided')
    }
    if (at >= props.to) end()
  }
  frame = requestAnimationFrame(tick)
}
function failed() {
  if (clip.state.value === 'loading') clip.onError()
  else end()
}
useStalledVideo(() => video.value, {
  playing: () => props.active && !props.loop && !done,
  patienceMs: 7_000,
  onStalled: end,
})
watch(
  () => props.active,
  active => {
    if (!active) {
      video.value?.pause()
      return
    }
    play()
    if (!frame) frame = requestAnimationFrame(tick)
  },
)
onMounted(() => {
  if (props.active) frame = requestAnimationFrame(tick)
})
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <div class="clip">
    <video
      v-if="clip.src.value"
      ref="video"
      :src="clip.src.value"
      muted
      playsinline
      preload="auto"
      @loadedmetadata="start"
      @canplay="active && play()"
      @ended="end"
      @error="failed"
    />
    <StageOverlay
      v-if="overlay"
      v-bind="overlay"
      titled
      :video="video"
      :wanted="clip.state.value === 'ready'"
    />
  </div>
</template>

<style scoped>
.clip,
.clip video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.clip video {
  object-fit: cover;
  object-position: var(--aim, 50% 50%);
}
</style>
