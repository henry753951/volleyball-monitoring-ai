import { highlightWindow, IMPACT_MS, type HighlightFlight } from './rallyHighlight'

export interface StageHit extends HighlightFlight {
  seconds: number
  freezeAt?: number
  bounds?: { start: number; end: number }
}
export interface StageCloseUp extends HighlightFlight {
  /** Film time, with contact always at the midpoint. */
  progress: number
  flightPortion?: number
  timing?: { start: number; hit: number; end: number }
  /** Camera time while the film is held at contact. */
  impact?: number
  /** Continue the real camera crop when the contact cannot be rendered in 3D. */
  slow?: boolean
}

export function highlightAt(hit: HighlightFlight, progress: number, impact?: number): StageCloseUp {
  const { trackId, hitFrame, flightEndFrame, landed } = hit
  return { trackId, hitFrame, flightEndFrame, landed, progress, impact }
}

export function closeUpAt(
  hit: StageHit,
  at: number,
  from: number,
  to: number,
): StageCloseUp | null {
  const start = Math.max(from, hit.bounds?.start ?? from)
  const end = Math.min(to, hit.bounds?.end ?? to)
  if (at < start || at > end || hit.seconds < start || hit.seconds > end) return null
  const shot = highlightAt(hit, closeUpProgress(at, start, hit.seconds, end))
  if (hit.flightSeconds != null && hit.flightSeconds > hit.seconds && end > hit.seconds) {
    shot.flightPortion = (hit.flightSeconds - hit.seconds) / (end - hit.seconds)
  }
  return shot
}

/** The transport owns entry/exit and contact. The camera can sample between pictures. */
export function closeUpProgress(seconds: number, start: number, hit: number, end: number) {
  const at = Math.max(start, Math.min(end, seconds))
  if (at === hit) return 0.5
  return at < hit ? (0.5 * (at - start)) / (hit - start) : 0.5 + (0.5 * (at - hit)) / (end - hit)
}

/** The reel has its own edit. A single rally can instead replay a short passage once. */
export function replayWindow(hit: StageHit | null, duration: number) {
  if (
    !hit ||
    !Number.isFinite(hit.seconds) ||
    !Number.isFinite(duration) ||
    hit.seconds < 0 ||
    hit.seconds >= duration
  )
    return null
  const { start, end } = highlightWindow(hit.seconds, duration, hit.bounds)
  if (start > hit.seconds || end < hit.seconds || start >= end) return null
  return { ...hit, start, end }
}

export function playCloseUp(
  video: HTMLVideoElement,
  hit: NonNullable<ReturnType<typeof replayWindow>>,
  options: {
    inPlace?: boolean
    paused: () => boolean
    canOrbit: () => boolean
    show: (frame: StageCloseUp) => void
    done: () => void
  },
) {
  let frame = 0
  let elapsed = 0
  let previous: number | null = null
  let struck = false
  let slow = false
  let cancelled = false
  const play = () =>
    void video.play().catch(error => {
      if (!cancelled && !options.paused() && error?.name !== 'AbortError') options.done()
    })
  function tick(now: number) {
    if (cancelled) return
    if (options.paused() || video.seeking) {
      previous = null
    } else if (
      !slow &&
      elapsed < IMPACT_MS &&
      (struck || video.currentTime >= hit.seconds) &&
      !options.canOrbit()
    ) {
      // Decide once, at contact. Never rewind for a renderer that came up late.
      // If it failed during the hold, release the media clock as well.
      slow = true
      if (struck) play()
      const view = closeUpAt(hit, video.currentTime, hit.start, hit.end)
      if (view) options.show({ ...view, slow: true })
    } else if (!slow && !struck && video.currentTime >= hit.seconds) {
      struck = true
      video.pause()
      // The playback clock can cross contact while the preceding frame is still displayed.
      // Seek inside the resolved sample, including when the clock only just crossed it.
      video.currentTime = Math.min(hit.freezeAt ?? hit.seconds, hit.end)
      previous = now
      options.show(highlightAt(hit, 0.5, 0))
    } else if (!slow && struck && elapsed < IMPACT_MS) {
      if (previous !== null) elapsed += now - previous
      previous = now
      options.show(highlightAt(hit, 0.5, Math.min(1, elapsed / IMPACT_MS)))
      if (elapsed >= IMPACT_MS) play()
    } else if (video.currentTime >= hit.end) {
      options.done()
      return
    } else {
      const view = closeUpAt(hit, video.currentTime, hit.start, hit.end)
      if (view) options.show(slow ? { ...view, slow: true } : view)
    }
    frame = requestAnimationFrame(tick)
  }
  if (!options.inPlace) {
    video.currentTime = hit.start
    play()
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
  }
}
