import { onBeforeUnmount, onMounted, readonly, ref } from 'vue'
import type { StageClipState, StageHealth } from '~/lib/stage/stageLink'
import { NO_LOAD, nextLoad, type StageLoad } from '~/utils/stage/stageLevel'
import { createFrameCounter, videoFacts } from '~/utils/stage/stageMeasure'

const SECOND_MS = 1_000
const WINDOW_S = 5
/** Loading and starting up says nothing about how the big screen runs. */
const SETTLE_S = 6

export interface StageProbe {
  /** The video that is on screen. */
  video: () => HTMLVideoElement | null
  sceneId: () => string
  /** Loading of the scene that was taken or prepared last. */
  clip: () => { state: StageClipState; progress: number; waiting: boolean }
  size: () => { width: number; height: number }
}

/** Measures the big screen with one frame counter and one timer, and lightens it when it is slow. */
export function useStageHealth(probe: StageProbe, report: (health: StageHealth) => void) {
  const level = ref(0)
  const counter = createFrameCounter()
  const dropped: number[] = []
  let load: StageLoad = NO_LOAD
  let lastVideo: HTMLVideoElement | null = null
  let lastDropped = 0
  let frame = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let seconds = 0

  function tick(now: number) {
    counter.frame(now)
    frame = requestAnimationFrame(tick)
  }
  function countDropped(video: HTMLVideoElement | null) {
    const total = video?.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0
    dropped.push(video && video === lastVideo ? Math.max(0, total - lastDropped) : 0)
    if (dropped.length > WINDOW_S) dropped.shift()
    lastVideo = video
    lastDropped = total
    return dropped.reduce((sum, value) => sum + value, 0)
  }
  function measure() {
    const now = performance.now()
    const hidden = document.hidden
    if (hidden) counter.reset()
    const frames = hidden ? null : counter.second(now)
    seconds += 1
    if (frames?.full && seconds > SETTLE_S && seconds % WINDOW_S === 0) {
      load = nextLoad(load, frames.lateShare, now)
      level.value = load.level
    }
    const video = probe.video()
    const facts = videoFacts(video)
    const clip = probe.clip()
    report({
      ...facts,
      fps: frames?.fps ?? null,
      late: frames?.late ?? 0,
      dropped: countDropped(video),
      clipState: clip.state,
      clipProgress: Math.round(clip.progress * 100) / 100,
      clipWaiting: clip.waiting,
      level: level.value,
      sceneId: probe.sceneId(),
      size: probe.size(),
      hidden,
      fullscreen: document.fullscreenElement !== null,
      at: Date.now(),
    })
  }
  onMounted(() => {
    frame = requestAnimationFrame(tick)
    timer = setInterval(measure, SECOND_MS)
  })
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    clearInterval(timer)
  })
  return { level: readonly(level) }
}
