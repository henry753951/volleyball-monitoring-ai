<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type {
  StageClipState,
  StageControl,
  StageLayers,
  StageTransport,
  TeamColors,
} from '~/lib/stageLink'
import { setRate } from '~/utils/stageClipReady'
import { rallyClipUrl } from '~/utils/stagePresentation'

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
}>()
const emit = defineEmits<{
  state: [value: Exclude<StageClipState, 'none'>]
  progress: [value: number]
  decided: []
  /** It plays from the start once more. */
  restarted: []
  ended: []
}>()

const rally = computed(() => props.match.rallies.find(item => item.id === props.rallyId) ?? null)
const url = computed(() => (rally.value ? rallyClipUrl(rally.value) : null))
const video = useTemplateRef<HTMLVideoElement>('video')
const clip = useStageVideo(
  () => video.value,
  () => url.value,
  { part: () => ({ from: 0, to: null }), stored: props.stored, wait: () => props.wait },
)
const finished = ref(false)
/** Stopped by the director. */
const paused = ref(false)
const gate = useStageGate()
/** Counts up when somebody goes elsewhere, so an old end cannot end it again. */
let round = 0

watch(clip.state, value => emit('state', value), { immediate: true })
watch([() => props.rate, video, clip.state], () => setRate(video.value, props.rate), {
  flush: 'post',
})
watch(clip.progress, value => emit('progress', value))
watch(
  [() => props.playing, video],
  ([playing, element]) => {
    if (!element) return
    if (playing && !finished.value && !paused.value) {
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
async function finish() {
  if (finished.value || !props.playing || props.still) return
  finished.value = true
  emit('decided')
  const mine = round
  if (!(await gate.settled(() => mine === round))) return
  if (props.again) return restart()
  stands = true
  emit('ended')
}
/** It has ended and stays on its last picture. */
let stands = false
function calm() {
  round += 1
}
const held = useTemplateRef<{ hold: (video: HTMLVideoElement | null) => void }>('held')
function restart() {
  calm()
  paused.value = false
  stands = false
  finished.value = false
  emit('restarted')
  if (!video.value) return
  held.value?.hold(video.value)
  video.value.currentTime = 0
  void video.value.play().catch(() => undefined)
}
watch(
  () => props.again,
  again => again && stands && props.playing && restart(),
)
function control(value: StageControl) {
  const element = video.value
  if (!element) return
  if (value.action === 'restart' || (value.action === 'toggle' && finished.value)) restart()
  else if (value.action === 'toggle') {
    paused.value = !paused.value
    if (paused.value) element.pause()
    else void element.play().catch(() => undefined)
  } else if (value.action === 'seek') {
    calm()
    if (finished.value) emit('restarted')
    finished.value = stands = false
    held.value?.hold(element)
    element.currentTime = Math.max(0, Math.min(element.duration || value.at, value.at))
    if (!paused.value) void element.play().catch(() => undefined)
  }
}
const transport = (): StageTransport => ({
  kind: 'rally',
  rallyId: props.rallyId,
  at: video.value?.currentTime ?? 0,
  duration: video.value?.duration || 0,
  paused: paused.value,
  ended: finished.value,
  part: 0,
  parts: 1,
})
defineExpose({ control, transport })
useStalledVideo(() => video.value, {
  playing: () => props.playing && !finished.value && !paused.value,
  patienceMs: 7_000,
  onStalled: finish,
})
</script>

<template>
  <div class="rally">
    <video
      v-if="clip.src.value"
      ref="video"
      :src="clip.src.value"
      muted
      playsinline
      preload="auto"
      @ended="finish"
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
      :wanted="clip.state.value === 'ready'"
      :over="finished"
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
</style>
