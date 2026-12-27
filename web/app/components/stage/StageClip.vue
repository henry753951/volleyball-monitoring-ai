<script setup lang="ts">
import type { StageClipState, StageFocus, StageLayers, TeamColors } from '~/lib/stageLink'
import { closeUpAt, replayWindow, type StageHit } from '~/utils/stageCloseUp'
import { useStageCloseUp } from '~/composables/useStageCloseUp'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'

/** One stretch of a rally clip. It slows down around the hit that matters. */
const props = withDefaults(
  defineProps<{
    src: string
    from: number
    to: number
    hit?: number
    hitTrack?: number | null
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
      quiet?: boolean
    } | null
  }>(),
  { hit: undefined, decidedAt: undefined, active: true, overlay: null },
)
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  /** The hit that matters has been seen. */
  decided: []
  closeUp: [visible: boolean]
  done: []
}>()
const motionSettings = useMotionSettings('stage')
const candidate = shallowRef<StageHit | null>(null)
const {
  highlight,
  frozen,
  start: startCloseUp,
  clear,
  orbitReady,
} = useStageCloseUp(visible => emit('closeUp', visible))
const SLOW_BEFORE_S = 0.3
const SLOW_AFTER_S = 0.45
let consumed = false

function clearCloseUp() {
  clear()
  if (video.value) video.value.playbackRate = 1
}

function showHit(element: HTMLVideoElement, at: number) {
  const hit = replayWindow(candidate.value, Math.min(props.to, element.duration || props.to))
  // A reel already contains the approach. Join that shot without seeking back or replaying it twice.
  // A late analysis response or seek must not join a partly zoomed shot.
  // If there is no approach left, keep the existing slow-motion fallback.
  if (!consumed && hit && at >= hit.start && hit.seconds - at >= 0.36) {
    consumed = true
    const joined = { ...hit, start: at }
    startCloseUp(element, joined, closeUpAt(joined, at, at, hit.end), {
      inPlace: true,
      paused: () => paused.value || !props.active,
      done: clearCloseUp,
    })
  }
  const slow =
    !consumed &&
    props.hit !== undefined &&
    at > props.hit - SLOW_BEFORE_S &&
    at < props.hit + SLOW_AFTER_S
  const rate = highlight.value || slow ? motionSettings.value.rate : 1
  if (element.playbackRate !== rate) element.playbackRate = rate
}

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
/** Stopped by the director. */
const paused = ref(false)
let done = false
let decided = false
const gate = useStageGate()
let round = 0
let settling = false

watch(clip.state, value => emit('state', value), { immediate: true })
watch(clip.progress, value => emit('progress', value))

function play() {
  if (paused.value || frozen.value || !props.active) return
  void video.value?.play().catch(() => undefined)
}
const held = useTemplateRef<{ hold: (video: HTMLVideoElement | null) => void }>('held')
function start() {
  clearCloseUp()
  consumed = false
  held.value?.hold(video.value)
  if (video.value) video.value.currentTime = props.from
}
function end() {
  if (highlight.value) clearCloseUp()
  if (props.loop) {
    start()
    play()
  } else if (!done && !settling) void finish()
}
/** The film goes on meanwhile; where it is over, its last picture stays. */
async function finish() {
  settling = true
  const mine = round
  const wanted = () => mine === round
  if (!decided || (await gate.settled(wanted, () => paused.value))) {
    if (!wanted()) return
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
    if (!done && !settling) showHit(element, at)
    if (!decided && props.decidedAt !== undefined && at >= props.decidedAt + DECIDED_AFTER_S) {
      decided = true
      emit('decided')
    }
    if (at >= props.to) end()
  }
  frame = requestAnimationFrame(tick)
}
defineExpose({
  toggle() {
    paused.value = !paused.value
    if (paused.value) video.value?.pause()
    else play()
  },
  seek(at: number) {
    if (!video.value) return
    clearCloseUp()
    consumed = props.hit !== undefined && at >= props.hit
    done = settling = false
    round += 1
    held.value?.hold(video.value)
    video.value.currentTime = Math.max(props.from, Math.min(props.to - 0.05, at))
    play()
  },
  times: () => ({
    at: Math.min(
      props.to - props.from,
      Math.max(0, (video.value?.currentTime ?? props.from) - props.from),
    ),
    duration: props.to - props.from,
    paused: paused.value,
  }),
})
function failed() {
  if (clip.state.value === 'loading') clip.onError()
  else end()
}
useStalledVideo(() => video.value, {
  playing: () => props.active && !props.loop && !done && !paused.value && !frozen.value,
  patienceMs: 7_000,
  onStalled: end,
})
watch(candidate, hit => {
  if (highlight.value && (!hit || hit.hitFrame !== highlight.value.hitFrame)) {
    const resume = frozen.value
    clearCloseUp()
    if (resume) play()
  }
})
watch(
  () => props.active,
  active => {
    if (!active) {
      clearCloseUp()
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
onBeforeUnmount(() => {
  clearCloseUp()
  cancelAnimationFrame(frame)
  round += 1
})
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
    <StageHeld ref="held" />
    <StageOverlay
      v-if="overlay"
      v-bind="overlay"
      :video="video"
      :allow-highlight="hit !== undefined && !loop"
      :reel-hit="hit"
      :clip-from="from"
      :clip-to="to"
      :reel-track="hitTrack"
      :highlight="highlight"
      @orbit-ready="orbitReady"
      @candidate="candidate = $event"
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
