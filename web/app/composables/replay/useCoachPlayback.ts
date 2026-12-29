import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { Kits } from '~/lib/twin/signs'
import { computed, getCurrentInstance, ref, watch, type Ref } from 'vue'
import {
  motionEnabled,
  motionFocus,
  motionPerson,
  motionTerm,
  showsOriginalView,
  type MotionOptions,
  type MotionFrame,
} from '~/utils/replay/motionLayers'
import { requestMediaPlay } from '~/utils/media/mediaPlaybackIntent'
import type { BallRoute } from '~/utils/stage/stageBallRoute'
import { replayVideoLayers } from '~/utils/replay/replayOverlay'
import { personLabel, type ReplayTouch } from '~/utils/replay/replayTouches'
import { providePictureLayout } from './usePictureLayout'
import { useRallyHighlight, type HighlightPlayer } from './useRallyHighlight'
import type { ReplayLayers } from './useReplayLayers'

interface CoachPlayback extends Omit<HighlightPlayer, 'reprise'> {
  duration: Readonly<Ref<number>>
  showFrame: (seconds: number) => void
  layers: Readonly<Ref<ReplayLayers>>
  motion: Readonly<Ref<MotionOptions>>
  chunk: Readonly<Ref<AnalysisFrameChunk | null>>
  route?: Readonly<Ref<BallRoute | null>>
  kits: Readonly<Ref<Kits>>
  /** A player page can lock a single track and stop after one contact. */
  focus?: () => number | null | undefined
  singleTouch?: () => boolean
  /** Only full replay has a separate court which can use data from a hidden layer. */
  court?: { saveData: Readonly<Ref<boolean>> }
}

function metres(n: number | undefined) {
  return n != null && Number.isFinite(n) ? n.toFixed(2) : '—'
}

/** Read the measured sample, before smoothing or camera transforms. */
function frameData(
  frames: readonly MotionFrame[],
  index: number,
  hits: readonly ReplayTouch[],
  focus?: number | null,
) {
  const frame = frames[index]
  if (!frame) return null
  const id = motionFocus(hits, index, focus)
  const player = motionPerson(frames, index, id)
  let contact: ReplayTouch | undefined
  for (const hit of hits) {
    if (hit.trackId !== id || !hit.person) continue
    if (!contact || Math.abs(hit.frame - index) < Math.abs(contact.frame - index)) contact = hit
  }
  const coords = (point: number[] | null | undefined) => [
    metres(point?.[0]),
    metres(point?.[1]),
    metres(point?.[2]),
  ]
  const height = (joint: number) => metres(player?.xyz?.[joint]?.[2])
  return {
    index,
    player: player
      ? (personLabel(contact?.person ?? null) ?? '球員')
      : id == null
        ? '未選定球員'
        : '這一幀未追蹤到該球員',
    ground: coords(player?.ground),
    ball: coords(frame.ball),
    wrists: [height(9), height(10)],
    ankles: [height(15), height(16)],
    track: player ? id : null,
    source: player?.sourceId ?? null,
    action:
      player?.action && Number.isFinite(player.prob)
        ? motionTerm(player.action) + ' ' + Math.round(player.prob * 100) + '%'
        : '—',
  }
}
export type CoachFrameData = ReturnType<typeof frameData>

/** Both coach players share display and replay state. Their playlists own what happens next. */
export function useCoachPlayback(player: CoachPlayback) {
  if (getCurrentInstance()) providePictureLayout()
  const { layers, motion, run, clock, court } = player
  const reel = useRallyHighlight({
    ...player,
    reprise: () => (layers.value.on && !player.singleTouch?.() ? motion.value.reprise : 'off'),
  })
  const { highlight, slow, hasMotion, motionFrames, repriseNote } = reel
  function seek(seconds: number) {
    const element = player.video.value
    if (!element?.readyState || !Number.isFinite(seconds)) return
    reel.cancel()
    // A picked touch calls play immediately, before the browser posts "seeking".
    player.ended.value = false
    element.currentTime = Math.max(0, Math.min(player.duration.value || seconds, seconds))
    player.showFrame(element.currentTime)
  }
  async function play() {
    const element = player.video.value
    if (!element) return
    if (player.ended.value || (element.ended && !element.seeking)) seek(0)
    await requestMediaPlay(element).catch(() => undefined)
  }
  const inspecting = ref(false)
  const inspect = computed(() => inspecting.value && !!run.value && !highlight.value)
  function onInspect(open: boolean) {
    inspecting.value = open
  }
  const technical = computed(() =>
    inspect.value
      ? frameData(motionFrames.value, clock.frame.value, player.touches.value, player.focus?.())
      : null,
  )
  const motionVisible = computed(
    () => !!highlight.value || (!!run.value && layers.value.on && motionEnabled(motion.value)),
  )
  const loadMotion = computed(
    () =>
      !!run.value &&
      (inspect.value ||
        motionVisible.value ||
        reel.enabled.value ||
        !!(court && (layers.value.on || !court.saveData.value))),
  )
  watch(loadMotion, load => {
    if (!load) reel.ready([])
  })
  const wide = computed(() => motion.value.view === 'follow' && reel.wide.value)
  const wholeCourt = computed(() => {
    const ready =
      motionVisible.value && hasMotion.value === true && !!motionFrames.value[clock.frame.value]
    return wide.value || showsOriginalView(motion.value.view, ready, !!highlight.value)
  })
  const pictureLayers = computed(() =>
    replayVideoLayers(layers.value, motion.value, motionFrames.value, player.focus?.()),
  )

  function onAvailability(value: boolean | undefined) {
    hasMotion.value = value
  }
  // The page must not render again for every picture.
  const frameNow = () => clock.frame.value
  const motionProps = computed(() => ({
    scope: 'coach' as const,
    wide: wide.value,
    runId: run.value,
    frame: frameNow,
    hits: player.touches.value,
    video: player.video.value,
    timeline: player.clipTimeUs?.(),
    fps: player.fps.value,
    chunk: player.chunk.value,
    route: player.route?.value,
    kits: player.kits.value,
    focus: player.focus?.(),
    forCourt: !!court,
    inspect: inspect.value,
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
    technical: technical.value,
    onInspect,
  }))
  // Pausing to inspect a contact must leave the ball and contact labels visible.
  const showCentrePlay = computed(() => !motionVisible.value && !(run.value && layers.value.on))
  return {
    reel,
    seek,
    play,
    showCentrePlay,
    motionVisible,
    loadMotion,
    wholeCourt,
    pictureLayers,
    motionProps,
    pickerProps,
  }
}
