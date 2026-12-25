/** When a clip may go on air: it has to play to its end without standing still. */
export interface ClipBuffer {
  /** `HTMLMediaElement.readyState` */
  readyState: number
  /** Loaded seconds in front of the first frame that will be shown. */
  ahead: number
  /** Seconds that will be played. */
  length: number
  /** Loaded seconds of the clip per second of waiting. */
  rate: number
  /** The browser has stopped loading by itself. */
  idle: boolean
}

const ENOUGH_S = 3
const FUTURE_DATA = 3
const ROUNDING_S = 0.2

export function clipIsReady({ readyState, ahead, length, rate, idle }: ClipBuffer) {
  if (readyState < FUTURE_DATA) return false
  if (ahead >= length - ROUNDING_S) return true
  if (ahead < Math.min(length, ENOUGH_S) - ROUNDING_S) return false
  // What is still missing arrives while the first part plays, but only on a line fast enough.
  return idle || ahead >= length * (1 - Math.min(1, rate * 0.9))
}

export function bufferedAhead(ranges: TimeRanges, at: number) {
  for (let index = 0; index < ranges.length; index += 1)
    if (ranges.start(index) <= at + 0.1 && ranges.end(index) > at) return ranges.end(index) - at
  return 0
}

/** Also as the default, or the browser goes back to normal speed when it loads the clip again. */
export function setRate(video: HTMLVideoElement | null, rate = 1) {
  if (!video) return
  video.defaultPlaybackRate = rate
  video.playbackRate = rate
}
