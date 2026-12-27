import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { computed, watch, type Ref } from 'vue'
import { motionEnabled, showsOriginalView, type MotionOptions } from '~/utils/motionLayers'
import { replayVideoLayers } from '~/utils/replayOverlay'
import { useRallyHighlight, type HighlightPlayer } from './useRallyHighlight'
import type { ReplayLayers } from './useReplayLayers'

interface CoachPlayback extends Omit<HighlightPlayer, 'reprise'> {
  layers: Readonly<Ref<ReplayLayers>>
  motion: Readonly<Ref<MotionOptions>>
  chunk: Readonly<Ref<AnalysisFrameChunk | null>>
  kits: Readonly<Ref<{ left: string; right: string }>>
  /** A player page can lock a single track and stop after one contact. */
  focus?: () => number | null | undefined
  singleTouch?: () => boolean
  /** Only full replay has a separate court which can use data from a hidden layer. */
  court?: { saveData: Readonly<Ref<boolean>> }
}

/** Both coach players share display and replay state. Their playlists own what happens next. */
export function useCoachPlayback(player: CoachPlayback) {
  const { layers, motion, run, clock, court } = player
  const reel = useRallyHighlight({
    ...player,
    reprise: () => (layers.value.on && !player.singleTouch?.() ? motion.value.reprise : 'off'),
  })
  const { highlight, slow, hasMotion, motionFrames, repriseNote } = reel
  const motionVisible = computed(
    () => !!highlight.value || (!!run.value && layers.value.on && motionEnabled(motion.value)),
  )
  const loadMotion = computed(
    () =>
      !!run.value &&
      (motionVisible.value ||
        reel.enabled.value ||
        !!(court && (layers.value.on || !court.saveData.value))),
  )
  watch(loadMotion, load => {
    if (!load) reel.ready([])
  })
  const wholeCourt = computed(() => {
    const ready =
      motionVisible.value && hasMotion.value === true && !!motionFrames.value[clock.frame.value]
    return showsOriginalView(motion.value.view, ready, !!highlight.value)
  })
  const pictureLayers = computed(() =>
    replayVideoLayers(layers.value, motion.value, motionFrames.value, player.focus?.()),
  )

  function onAvailability(value: boolean | undefined) {
    hasMotion.value = value
  }
  const motionProps = computed(() => ({
    scope: 'coach' as const,
    runId: run.value,
    frame: clock.frame.value,
    hits: player.touches.value,
    video: player.video.value,
    timeline: player.clipTimeUs?.(),
    chunk: player.chunk.value,
    kits: player.kits.value,
    focus: player.focus?.(),
    forCourt: !!court,
    showBall: layers.value.ball,
    highlight: slow.value ? null : highlight.value,
    cameraShot: slow.value ? highlight.value : null,
    onReady: reel.ready,
    onOrbitReady: reel.orbitReady,
    onAvailability,
  }))
  const pickerProps = computed(() => ({
    available: !!run.value,
    layers: layers.value,
    replaying: !!highlight.value,
    hasMotion: hasMotion.value,
    repriseNote: repriseNote.value,
  }))
  return { reel, motionVisible, loadMotion, wholeCourt, pictureLayers, motionProps, pickerProps }
}
