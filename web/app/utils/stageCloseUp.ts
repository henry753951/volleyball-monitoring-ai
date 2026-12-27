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
  /** Keep the camera on the real footage, by choice or when the orbit is unavailable. */
  slow?: boolean
}

export function highlightAt(hit: HighlightFlight, progress: number, impact?: number): StageCloseUp {
  const { trackId, hitFrame, flightEndFrame, landed } = hit
  return {
    trackId,
    hitFrame,
    flightEndFrame,
    landed,
    progress,
    impact,
    ...(hit.block ? { block: hit.block } : {}),
  }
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

// For very close contacts reserve about a third of a second to see the hands at the net.
// The media clock remains authoritative. Only the short transfer changes speed.
export function startBlockTempo(video: HTMLVideoElement, hit: StageHit) {
  const block = hit.block
  if (!block || block.seconds <= hit.seconds || block.seconds >= (hit.bounds?.end ?? Infinity))
    return
  const base = video.playbackRate
  const span = block.seconds - (hit.freezeAt ?? hit.seconds)
  const slow = Math.max(0.065, span / 0.32)
  if (!Number.isFinite(base) || !Number.isFinite(slow) || slow >= base || span <= 0) return
  let own = base
  let raf = 0
  function set(rate: number) {
    if (rate === own) return
    try {
      video.playbackRate = rate
      own = video.playbackRate
    } catch {
      /* The selected speed remains usable on devices with a narrower media range. */
    }
  }
  function stop() {
    cancelAnimationFrame(raf)
    if (video.playbackRate === own) set(base)
  }
  function tick() {
    if (video.playbackRate !== own) return
    const at = video.currentTime
    if (video.ended || at < hit.seconds - 0.05 || at >= block!.seconds + 0.055) return stop()
    const t = Math.max(0, (at - block!.seconds) / 0.055)
    set(slow + (base - slow) * t * t * (3 - 2 * t))
    raf = requestAnimationFrame(tick)
  }
  tick()
  return stop
}

export function playCloseUp(
  video: HTMLVideoElement,
  hit: NonNullable<ReturnType<typeof replayWindow>>,
  options: {
    inPlace?: boolean
    paused: () => boolean
    allowOrbit: () => boolean
    canOrbit: () => boolean
    show: (frame: StageCloseUp) => void
    done: () => void
  },
) {
  let frame = 0
  let elapsed = 0
  let previous: number | null = null
  let struck = false
  let releaseTempo: (() => void) | undefined
  // Once the director chooses real footage, stay with it until the next highlight.
  let slow = !options.allowOrbit()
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
      (!options.allowOrbit() ||
        (elapsed < IMPACT_MS &&
          (struck || video.currentTime >= hit.seconds) &&
          !options.canOrbit()))
    ) {
      // Decide once, at contact. Never rewind for a renderer that came up late.
      // If it failed during the hold, release the media clock as well.
      releaseTempo?.()
      slow = true
      if (struck && elapsed < IMPACT_MS) play()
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
      if (elapsed >= IMPACT_MS) {
        releaseTempo = startBlockTempo(video, hit)
        play()
      }
    } else if (video.currentTime >= hit.end) {
      releaseTempo?.()
      options.done()
      return
    } else {
      const view = closeUpAt(hit, video.currentTime, hit.start, hit.end)
      if (view) options.show(slow ? { ...view, slow: true } : view)
    }
    frame = requestAnimationFrame(tick)
  }
  const first = highlightAt(hit, 0)
  options.show(slow ? { ...first, slow: true } : first)
  if (!options.inPlace) {
    video.currentTime = hit.start
    play()
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    releaseTempo?.()
    cancelAnimationFrame(frame)
  }
}
