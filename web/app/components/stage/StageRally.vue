<script setup lang="ts">
import { useRafFn } from '@vueuse/core'
import { useStagePlaying } from '~/composables/stage/useStagePlaying'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type {
  StageClipState,
  StageControl,
  StageLayers,
  StageTransport,
  TeamColors,
} from '~/lib/stage/stageLink'
import type { RallyHighlight } from '~/utils/replay/rallyHighlight'
import { replayWindow } from '~/utils/stage/stageCloseUp'
import { useStageCloseUp } from '~/composables/stage/useStageCloseUp'
import { setRate } from '~/utils/stage/stageClipReady'
import { rallyClipUrl } from '~/utils/stage/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  rallyId: string
  /** On screen. Before that the clip is loaded and stands on its first frame. */
  playing: boolean
  layers: StageLayers
  colors: TeamColors
  level: number
  /** The whole clip is stored on this computer before it plays. */
  stored?: boolean
  /** The big screen is loading this clip already. */
  wait?: boolean
  still?: boolean
  rate?: number
  /** Starts over instead of ending. */
  again?: boolean
  /** A director-selected rally, independent of match playback. */
  allowHighlight?: boolean
}>()
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  decided: []
  /** It plays from the start once more. */
  restarted: []
  closeUp: [visible: boolean]
  ended: []
}>()

const rally = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const url = computed(() => (rally.value ? rallyClipUrl(rally.value) : null))
const video = useTemplateRef<HTMLVideoElement>('video')
const canRun = useStagePlaying(() => props.playing)
const clip = useStageVideo(
  () => video.value,
  () => url.value,
  { part: () => ({ from: 0, to: null }), stored: props.stored, wait: () => props.wait },
)
const finished = ref(false)
/** The ball is dead and the point is told, while the film still runs out in slow motion. */
const landing = ref(false)
const TAIL_S = 0.5
const TAIL_RATE = 0.34
const REPLAY_TAIL_S = 0.7
/** Stopped by the director. */
const paused = ref(false)
const gate = useStageGate()
const motionSettings = useMotionSettings('stage')
const allowHighlight = computed(() =>
  Boolean(
    props.allowHighlight && !props.still && props.layers.on && motionSettings.value.autoHighlight,
  ),
)
const candidate = shallowRef<RallyHighlight | null>(null)
const {
  highlight,
  frozen,
  start: startReplay,
  clear: cancelReplay,
  orbitReady,
} = useStageCloseUp(visible => emit('closeUp', visible))
let consumed = false
/** Counts up when somebody goes elsewhere, so an old end cannot end it again. */
let round = 0

watch(clip.state, value => emit('state', value), { immediate: true })
// A highlight keeps its own tempo.
watch(
  [() => props.rate, video, clip.state, highlight],
  () => !highlight.value && setRate(video.value, props.rate),
  { flush: 'post' },
)
watch(clip.progress, value => emit('progress', value))
watch(
  [canRun, video],
  ([playing, element]) => {
    if (!element) return
    if (playing && !finished.value && !paused.value && !frozen.value) {
      void element.play().catch(() => undefined)
    } else element.pause()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  calm()
})

function failed() {
  if (clip.state.value === 'loading') clip.onError()
  else finish()
}
/** The announcement begins in moving pictures: a picture that stops looks like a fault. */
useRafFn(() => {
  const element = video.value
  if (!element || landing.value || finished.value || !canRun.value || paused.value) return
  if (props.still || !element.duration || element.paused) return
  const left = element.duration - element.currentTime
  if (highlight.value) {
    if (!frozen.value && consumed && element.currentTime >= replayEnd - REPLAY_TAIL_S) land()
  } else if (left <= TAIL_S && !available()) {
    setRate(element, (props.rate ?? 1) * TAIL_RATE)
    land()
  }
})
let replayEnd = Number.POSITIVE_INFINITY
function land() {
  landing.value = true
  emit('decided')
}
function available() {
  return allowHighlight.value && !consumed && video.value
    ? replayWindow(candidate.value, video.value.duration)
    : null
}
function endOfFilm() {
  if (finished.value || !props.playing || props.still) return
  const hit = available()
  const element = video.value
  if (!hit || !element) return finish()
  consumed = true
  replayEnd = candidate.value?.script.end ?? Number.POSITIVE_INFINITY
  paused.value = false
  held.value?.hold(element)
  startReplay(element, hit, {
    allowOrbit: () => motionSettings.value.orbitHighlight !== false,
    rates: () => ({ slow: motionSettings.value.rate, real: props.rate ?? 1 }),
    paused: () => paused.value || !canRun.value,
    done: finish,
  })
}
watch([allowHighlight, candidate], ([allow, hit]) => {
  if (highlight.value && (!allow || !hit || hit.trackId !== highlight.value.trackId)) void finish()
})
async function finish(skip = false) {
  if (finished.value || !props.playing || props.still) return
  finished.value = true
  if (highlight.value) {
    video.value?.pause()
    cancelReplay()
  }
  if (!skip && !landing.value) emit('decided')
  const mine = round
  if (!skip && !(await gate.settled(() => mine === round))) return
  if (props.again) return restart()
  stands = true
  emit('ended')
}
/** It has ended and stays on its last picture. */
let stands = false
function calm() {
  round += 1
  if (landing.value) setRate(video.value, props.rate)
  landing.value = false
  replayEnd = Number.POSITIVE_INFINITY
  cancelReplay()
}
const held = useTemplateRef<{ hold: (video: HTMLVideoElement | null) => void }>('held')
function restart() {
  calm()
  consumed = false
  paused.value = false
  stands = false
  finished.value = false
  emit('restarted')
  if (!video.value) return
  held.value?.hold(video.value)
  video.value.currentTime = 0
  if (canRun.value) void video.value.play().catch(() => undefined)
}
watch(
  () => props.again,
  again => again && stands && props.playing && restart(),
)
function control(value: StageControl) {
  const element = video.value
  if (!element) return
  if (value.action === 'next') {
    if (highlight.value) void finish(true)
    else if (available()) void endOfFilm()
  } else if (
    value.action === 'restart' ||
    value.action === 'previous' ||
    (value.action === 'toggle' && finished.value)
  )
    restart()
  else if (value.action === 'toggle') {
    paused.value = !paused.value
    if (paused.value) element.pause()
    else if (canRun.value && !frozen.value) void element.play().catch(() => undefined)
  } else if (value.action === 'seek') {
    if (finished.value || highlight.value) emit('restarted')
    calm()
    finished.value = stands = false
    held.value?.hold(element)
    element.currentTime = Math.max(0, Math.min(element.duration || value.at, value.at))
    if (canRun.value && !paused.value) void element.play().catch(() => undefined)
  }
}
const transport = (): StageTransport => ({
  kind: 'rally',
  rallyId: props.rallyId,
  at: video.value?.currentTime ?? 0,
  duration: video.value?.duration || 0,
  paused: paused.value,
  ended: finished.value,
  part: highlight.value ? 1 : 0,
  parts: highlight.value || available() ? 2 : 1,
})
defineExpose({ control, transport })
useStalledVideo(() => video.value, {
  playing: () => canRun.value && !finished.value && !paused.value && !frozen.value,
  patienceMs: 7_000,
  onStalled: finish,
})
</script>

<template>
  <div class="rally" :class="{ drifts: landing || finished }">
    <video
      v-if="clip.src.value"
      ref="video"
      :src="clip.src.value"
      muted
      playsinline
      preload="auto"
      @ended="endOfFilm"
      @error="failed"
    />
    <StageHeld ref="held" />
    <StageOverlay
      v-if="!still"
      :rally-id="rallyId"
      :match="match"
      :analytics="analytics"
      :video="video"
      :layers="layers"
      :colors="colors"
      :level="level"
      :wanted="clip.state.value !== 'failed' && (!wait || !!clip.src.value)"
      :waiting="!playing"
      :over="finished || landing"
      :wide="finished && consumed"
      :allow-highlight="allowHighlight"
      :highlight="highlight"
      @orbit-ready="orbitReady"
      @candidate="candidate = $event"
    />
  </div>
</template>

<style scoped>
.rally,
.rally video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.rally video {
  object-fit: cover;
}
/* After the last frame the picture keeps moving towards the middle. */
.rally.drifts {
  transform: scale(1.07);
  transition: transform 4.5s cubic-bezier(0.2, 0.4, 0.4, 1);
}
@media (prefers-reduced-motion: reduce) {
  .rally.drifts {
    transform: none;
  }
}
</style>
