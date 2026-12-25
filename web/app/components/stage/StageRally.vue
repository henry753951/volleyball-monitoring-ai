<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StageClipState, StageLayers, TeamColors } from '~/lib/stageLink'
import { setRate } from '~/utils/stageClipReady'
import { rallyClipUrl, stageTeams } from '~/utils/stagePresentation'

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
const HOLD_MS = 3_400
let holdTimer: ReturnType<typeof setTimeout> | undefined

watch(clip.state, value => emit('state', value), { immediate: true })
watch([() => props.rate, video, clip.state], () => setRate(video.value, props.rate), {
  flush: 'post',
})
watch(clip.progress, value => emit('progress', value))
watch(
  [() => props.playing, video],
  ([playing, element]) => {
    if (!element) return
    if (playing && !finished.value) {
      void element.play().catch(() => undefined)
    } else element.pause()
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  clearTimeout(holdTimer)
})

const teams = computed(() => stageTeams(props.match))
const sideOf = (teamId: string | null | undefined) =>
  !teamId || !teams.value ? null : teamId === teams.value.home.id ? 'home' : 'away'
const winner = computed(() => sideOf(rally.value?.scoring_team_id))

function failed() {
  if (clip.state.value === 'loading') clip.onError()
  else finish()
}
function finish() {
  if (finished.value || !props.playing || props.still) return
  finished.value = true
  emit('decided')
  holdTimer = setTimeout(() => {
    if (props.again) return restart()
    stands = true
    emit('ended')
  }, HOLD_MS)
}
/** It has ended and stays on its last picture. */
let stands = false
const round = ref(0)
function restart() {
  stands = false
  finished.value = false
  round.value += 1
  emit('restarted')
  if (!video.value) return
  video.value.currentTime = 0
  void video.value.play().catch(() => undefined)
}
watch(
  () => props.again,
  again => again && stands && props.playing && restart(),
)
useStalledVideo(() => video.value, {
  playing: () => props.playing && !finished.value,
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
    <StageRallyTitle :rally="rally" :playing="playing && !still" :round="round" />
    <Transition name="point">
      <div v-if="finished && winner && teams" class="rally__point" :class="winner">
        <StageFit :text="teams[winner].name" :size="52" :width="620" :weight="720" :widest="104" />
        <span>得分</span>
      </div>
    </Transition>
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
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
.rally__point {
  position: absolute;
  bottom: 48px;
  left: 48px;
  width: fit-content;
  max-width: 1100px;
  height: 104px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 0 36px 0 32px;
  border-left: 5px solid var(--kit);
  border-radius: 3px;
  background: #14171cf2;
}
.rally__point > span:not(.fit) {
  font-size: 34px;
  font-weight: 500;
}
.point-enter-active {
  /* Together with the point in the corner. */
  transition: clip-path var(--plate);
}
.point-enter-from {
  clip-path: inset(0 100% 0 0);
}
.point-enter-to {
  clip-path: inset(0);
}
</style>
