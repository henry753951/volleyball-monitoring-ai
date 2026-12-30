<script setup lang="ts">
import { useStagePlaying } from '~/composables/stage/useStagePlaying'
import type { StageClipState, StageFocus, StageLayers, TeamColors } from '~/lib/stage/stageLink'
import { setRate } from '~/utils/stage/stageClipReady'
import type { RallyHighlight } from '~/utils/replay/rallyHighlight'
import { replayWindow } from '~/utils/stage/stageCloseUp'
import { useStageCloseUp } from '~/composables/stage/useStageCloseUp'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'

/**
 * One stretch of a rally. In a reel a winning hit is told by its highlight alone, so the clip is
 * ready only when its figures are. When they do not come, the passage itself is shown, once.
 */
const props = withDefaults(
  defineProps<{
    src: string
    from: number
    to: number
    rate?: number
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
      quiet?: boolean
      titled?: boolean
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
const candidate = shallowRef<RallyHighlight | null>(null)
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
    motionSettings.value.replays.length > 0 &&
    (props.hit !== undefined || props.decidedAt !== undefined),
)
const consumed = ref(false)
const finished = ref(false)

function replay(element: HTMLVideoElement) {
  if (!allowHighlight.value || consumed.value) return false
  // The script uses all the film there is, also after the end of the passage.
  const hit = replayWindow(candidate.value, element.duration || props.to)
  if (!hit || hit.seconds < props.from || hit.seconds > props.to) return false
  consumed.value = true
  decided = props.decidedAt !== undefined
  held.value?.hold(element)
  startCloseUp(element, hit, {
    allowOrbit: () => motionSettings.value.replays.includes('orbit'),
    rates: () => ({ slow: motionSettings.value.rate, real: props.rate }),
    paused: () => paused.value || !canRun.value,
    done: finish,
  })
  return true
}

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
/** Until then nobody has seen enough of the passage to notice that the highlight took over. */
const OPENING_S = 0.3
/** Stopped by the director. */
const paused = ref(false)
let decided = false
const gate = useStageGate()
let round = 0

// The looping player card keeps its short, in-place slow motion. A highlight has its own tempo.
function applySpeed() {
  const element = video.value
  if (!element || highlight.value) return
  const card =
    props.loop &&
    props.hit !== undefined &&
    element.currentTime > props.hit - 0.3 &&
    element.currentTime < props.hit + 0.45
  const rate = card ? motionSettings.value.rate : props.rate
  if (element.playbackRate !== rate || element.defaultPlaybackRate !== rate) setRate(element, rate)
}
watch(
  [video, () => props.rate, () => motionSettings.value.rate, () => !!highlight.value],
  applySpeed,
)
/** The film can be there before the figures; the doors stay closed a little longer for them. */
const FIGURES_WAIT_MS = 3_000
const waited = ref(false)
let patience: ReturnType<typeof setTimeout> | undefined
const told = computed(() => props.hit === undefined || !allowHighlight.value)
const state = computed(() =>
  clip.state.value === 'ready' && !told.value && !candidate.value && !waited.value
    ? 'loading'
    : clip.state.value,
)
watch(
  clip.state,
  value => {
    clearTimeout(patience)
    if (value === 'ready') patience = setTimeout(() => (waited.value = true), FIGURES_WAIT_MS)
  },
  { immediate: true },
)
watch(state, value => emit('state', value), { immediate: true })
watch(clip.progress, value => emit('progress', value))

const opens = (element: HTMLVideoElement) =>
  props.hit !== undefined && !props.loop && element.currentTime < props.from + OPENING_S
const canRun = useStagePlaying(() => props.active)
function play() {
  if (paused.value || frozen.value || finished.value || !canRun.value) return
  if (highlight.value && video.value?.ended) return
  // Before the first picture moves: the hall is being set up now, and the page may miss a moment.
  if (video.value && opens(video.value) && replay(video.value)) return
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
  decided = props.decidedAt !== undefined && element.currentTime >= props.decidedAt
  if (props.hit !== undefined || !replay(element)) void finish()
}
/** Hold the last picture while the one score announcement completes. */
async function finish() {
  if (finished.value || !canRun.value) return
  finished.value = true
  video.value?.pause()
  clear()
  if (decided) emit('decided')
  const mine = round
  const wanted = () => mine === round && props.active
  if (decided && !(await gate.settled(wanted, () => paused.value))) return
  if (wanted()) emit('done')
}
function tick() {
  frame = 0
  if (!canRun.value) return
  const element = video.value
  if (element && !element.seeking && !paused.value && !finished.value && !highlight.value) {
    const at = element.currentTime
    if (props.loop) applySpeed()
    if (at >= props.to) end()
    else if (opens(element)) replay(element)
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
    decided = finished.value = false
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
  // Behind the doors it stands still on purpose.
  playing: () => canRun.value && !props.loop && !finished.value && !paused.value && !frozen.value,
  patienceMs: 7_000,
  onStalled: finish,
})
watch([allowHighlight, candidate], ([allow, hit]) => {
  const shot = highlight.value
  if (shot && (!allow || hit?.hitFrame !== shot.hitFrame || hit.trackId !== shot.trackId))
    void finish()
})
watch(canRun, active => {
  if (!active) {
    clear()
    video.value?.pause()
    return
  }
  play()
  if (!frame) frame = requestAnimationFrame(tick)
})
onMounted(() => {
  if (canRun.value) frame = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  clear()
  cancelAnimationFrame(frame)
  clearTimeout(patience)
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
      :waiting="!active"
      :over="finished"
      :clip-from="from"
      :clip-to="to"
      :highlight="highlight"
      @orbit-ready="orbitReady"
      @candidate="candidate = $event"
      :wanted="clip.state.value !== 'failed' && (!!clip.src.value || (active && !wait))"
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
