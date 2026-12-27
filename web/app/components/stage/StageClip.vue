<script setup lang="ts">
import type { StageClipState, StageFocus, StageLayers, TeamColors } from '~/lib/stageLink'
import { setRate } from '~/utils/stageClipReady'
import { highlightAt, replayWindow, type StageHit } from '~/utils/stageCloseUp'
import { useStageCloseUp } from '~/composables/useStageCloseUp'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'

/** One stretch of a rally. A reel can append one close-up after its uncut first pass. */
const props = withDefaults(
  defineProps<{
    src: string
    from: number
    to: number
    rate?: number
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
  { rate: 1, hit: undefined, decidedAt: undefined, active: true, overlay: null },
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
const allowHighlight = computed(
  () =>
    !props.loop &&
    !!props.overlay?.layers.on &&
    motionSettings.value.autoHighlight &&
    (props.hit !== undefined || props.decidedAt !== undefined),
)
const consumed = ref(false)
const finished = ref(false)

function replay(element: HTMLVideoElement) {
  if (!allowHighlight.value || consumed.value) return false
  const hit = replayWindow(candidate.value, Math.min(props.to, element.duration || props.to))
  if (!hit || hit.seconds < props.from || hit.seconds >= hit.end) return false
  const start = Math.max(props.from, hit.start)
  if (start >= hit.seconds) return false
  consumed.value = true
  held.value?.hold(element)
  startCloseUp(element, { ...hit, start }, highlightAt(hit, 0), {
    paused: () => paused.value || !props.active,
    done: finish,
  })
  return true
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
let decided = false
const gate = useStageGate()
let round = 0

// The looping player card keeps its short, in-place slow motion. The reel never
// changes speed during the original passage, even when the analysis arrives late.
function applySpeed() {
  const element = video.value
  if (!element) return
  const card =
    props.loop &&
    props.hit !== undefined &&
    element.currentTime > props.hit - 0.3 &&
    element.currentTime < props.hit + 0.45
  const rate = highlight.value || card ? motionSettings.value.rate : props.rate
  if (element.playbackRate !== rate || element.defaultPlaybackRate !== rate) setRate(element, rate)
}
watch(
  [video, () => props.rate, () => motionSettings.value.rate, () => !!highlight.value],
  applySpeed,
)
watch(clip.state, value => emit('state', value), { immediate: true })
watch(clip.progress, value => emit('progress', value))

function play() {
  if (paused.value || frozen.value || finished.value || !props.active) return
  void video.value?.play().catch(() => undefined)
}
const held = useTemplateRef<{ hold: (video: HTMLVideoElement | null) => void }>('held')
function start() {
  clear()
  consumed.value = finished.value = false
  held.value?.hold(video.value)
  if (video.value) video.value.currentTime = props.from
  applySpeed()
}
function decide(at: number, atEnd = false) {
  if (decided || props.decidedAt === undefined) return
  // A trimmed source may end immediately after the winning contact.
  if (at < props.decidedAt + (atEnd ? 0 : DECIDED_AFTER_S)) return
  decided = true
  emit('decided')
}
function end() {
  const element = video.value
  if (!element || !props.active || finished.value) return
  if (props.loop) {
    start()
    play()
    return
  }
  if (highlight.value) {
    // The original ended event can arrive after the frame callback sought into the replay.
    if (element.ended) void finish()
    return
  }
  decide(element.currentTime, true)
  if (!replay(element)) void finish()
}
/** Hold the last picture while the one score announcement completes. */
async function finish() {
  if (finished.value || !props.active) return
  finished.value = true
  video.value?.pause()
  clear()
  const mine = round
  const wanted = () => mine === round && props.active
  if (decided && !(await gate.settled(wanted, () => paused.value))) return
  if (wanted()) emit('done')
}
function tick() {
  frame = 0
  if (!props.active) return
  const element = video.value
  if (element && !element.seeking && !paused.value && !finished.value && !highlight.value) {
    const at = element.currentTime
    if (props.loop) applySpeed()
    else decide(at)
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
    // Scrubbing out of a replay does not arm another replay of the same contact.
    clear()
    finished.value = false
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
  else if (props.loop) end()
  else void finish()
}
useStalledVideo(() => video.value, {
  playing: () => props.active && !props.loop && !finished.value && !paused.value && !frozen.value,
  patienceMs: 7_000,
  onStalled: finish,
})
watch([allowHighlight, candidate], ([allow, hit]) => {
  const shot = highlight.value
  if (shot && (!allow || hit?.hitFrame !== shot.hitFrame || hit.trackId !== shot.trackId))
    void finish()
})
watch(
  () => props.active,
  active => {
    if (!active) {
      clear()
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
  clear()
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
      :allow-highlight="allowHighlight"
      :wide="finished && consumed"
      :over="finished"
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
