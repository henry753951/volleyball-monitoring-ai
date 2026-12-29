import type { LiveDelay } from '../media/liveClock'
import { bufferedAhead } from './stageClipReady'

export interface FeedFacts {
  bitrateKbps: number | null
  downKbps: number | null
  delay: LiveDelay | null
}
/** What only the player of the live stream knows about its video. */
export const feedFacts = new WeakMap<HTMLVideoElement, () => FeedFacts>()

const LATE_FRAME_MS = 34
const WINDOW_S = 5

/** Counts the frames of the page: how many there are and how many came too late. */
export function createFrameCounter() {
  let last = 0
  let frames = 0
  let late = 0
  let since = 0
  const seconds: { frames: number; late: number; ms: number }[] = []
  return {
    frame(now: number) {
      if (last) {
        frames += 1
        if (now - last > LATE_FRAME_MS) late += 1
      }
      last = now
    },
    /** Closes one second. */
    second(now: number) {
      const ms = since ? now - since : 0
      since = now
      if (ms) seconds.push({ frames, late, ms })
      if (seconds.length > WINDOW_S) seconds.shift()
      const current = { frames, ms }
      frames = 0
      late = 0
      return {
        fps: current.ms ? Math.round((current.frames * 1_000) / current.ms) : null,
        late: seconds.reduce((sum, item) => sum + item.late, 0),
        lateShare:
          seconds.reduce((sum, item) => sum + item.late, 0) /
          Math.max(
            1,
            seconds.reduce((sum, item) => sum + item.frames, 0),
          ),
        full: seconds.length === WINDOW_S,
      }
    },
    /** A covered window draws nothing; that says nothing about the computer. */
    reset() {
      last = since = frames = late = 0
      seconds.length = 0
    },
  }
}

export function videoFacts(video: HTMLVideoElement | null) {
  const feed = video ? feedFacts.get(video)?.() : undefined
  return {
    bufferS: video?.readyState
      ? Math.round(bufferedAhead(video.buffered, video.currentTime) * 10) / 10
      : null,
    bitrateKbps: feed?.bitrateKbps ?? null,
    downKbps: feed?.downKbps ?? null,
    liveDelayS: feed?.delay?.totalS ?? null,
    liveBufferS: feed?.delay?.bufferS ?? null,
    liveShownAt: feed?.delay?.shownAt ?? null,
  }
}
