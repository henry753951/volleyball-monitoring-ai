import {
  HOLD_MS,
  tempoAt,
  type HighlightRates,
  type HighlightScript,
} from '../replay/highlightScript'
import type { HighlightFlight, RallyHighlight } from '../replay/rallyHighlight'

export interface StageCloseUp extends HighlightFlight {
  script: HighlightScript
  /** Seconds of the film. */
  at: number
  /** How far the hold at the deciding contact has come, while it lasts. */
  impact?: number
  /** The hold is over. */
  struck?: boolean
  /** Keep the camera on the real footage, by choice or when the twin is unavailable. */
  slow?: boolean
}

export function closeUpAt(
  hit: RallyHighlight,
  at: number,
  state: Pick<StageCloseUp, 'impact' | 'struck' | 'slow'> = {},
): StageCloseUp {
  const { trackId, hitFrame, fps, ball, block, flightEndFrame, landed, script } = hit
  return { trackId, hitFrame, fps, ball, block, flightEndFrame, landed, script, at, ...state }
}

/** A player that reached the very end would start over with the next `play`. */
const LAST_PICTURE_S = 0.05
/** The script inside the film that there really is. */
export function replayWindow(hit: RallyHighlight | null, duration: number): RallyHighlight | null {
  if (!hit || !(hit.seconds >= 0) || !(hit.script.last < duration - LAST_PICTURE_S)) return null
  const { script } = hit
  const end = duration - LAST_PICTURE_S
  if (script.end <= end) return hit
  const back = Math.min(script.back, (script.last + end) / 2)
  return { ...hit, script: { ...script, end, back, dead: Math.min(script.dead, end) } }
}

/** Small steps in speed cannot be seen, but every one of them makes the player work. */
const TEMPO_STEP = 0.02
/** Sets the speed that the script wants at this moment of the film. */
export function followTempo(
  video: HTMLVideoElement,
  script: HighlightScript,
  rates: HighlightRates,
) {
  const rate = tempoAt(script, video.currentTime, rates)
  const arrived = rate === rates.slow || rate === Math.min(1, rates.real)
  if (Math.abs(video.playbackRate - rate) < (arrived ? 0.001 : TEMPO_STEP)) return
  try {
    video.playbackRate = rate
  } catch {
    /* A device with a narrower range keeps the speed it has. */
  }
}

/** A step this long is a jump in the film, not a player that starts slowly. */
const JUMP_S = 0.2
const SETTLE_S = 0.15
/**
 * The film stands still for some pictures when it starts again after the hold, and then hurries on.
 * In slow motion that is a leap of the camera, so the camera has a clock that runs evenly and only
 * leans towards the film.
 */
export function evenClock() {
  let script: HighlightScript | null = null
  let at = 0
  let seen = 0
  return (
    shot: Pick<StageCloseUp, 'script' | 'impact'>,
    video: Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'playbackRate'>,
    now = performance.now(),
  ) => {
    const film = video.currentTime
    const passed = Math.min(0.1, Math.max(0, (now - seen) / 1_000))
    if (shot.impact !== undefined) at = shot.script.decide
    else if (script !== shot.script || video.paused || Math.abs(film - at) > JUMP_S) at = film
    else {
      const even = at + passed * video.playbackRate
      at = Math.max(at, even + (film - even) * (1 - Math.exp(-passed / SETTLE_S)))
    }
    script = shot.script
    seen = now
    return at
  }
}

/** A throttled page can run past the contact; then the film goes back to it. */
const MISSED_S = 0.05
/** Stops the film on the contact that decides. */
export function holdFilm(video: HTMLVideoElement, hit: RallyHighlight) {
  if (video.currentTime - hit.script.decide > MISSED_S)
    video.currentTime = Math.min(hit.freezeAt, hit.script.end)
}

/** The same passage once more in another view: no camera of its own and no stop at the hit. */
export function playPassage(
  video: HTMLVideoElement,
  { script }: RallyHighlight,
  options: { paused: () => boolean; rates: () => HighlightRates; done: () => void },
) {
  let frame = 0
  let cancelled = false
  function tick() {
    if (cancelled) return
    frame = requestAnimationFrame(tick)
    if (options.paused() || video.seeking) return
    const at = video.currentTime
    if (at >= script.end || video.ended || at < script.start - MISSED_S) {
      cancelAnimationFrame(frame)
      options.done()
      return
    }
    followTempo(video, script, options.rates())
  }
  video.currentTime = script.start
  followTempo(video, script, options.rates())
  void video.play().catch(error => {
    if (!cancelled && !options.paused() && error?.name !== 'AbortError') options.done()
  })
  frame = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
  }
}

export function playCloseUp(
  video: HTMLVideoElement,
  hit: RallyHighlight,
  options: {
    paused: () => boolean
    rates: () => HighlightRates
    allowOrbit: () => boolean
    canOrbit: () => boolean
    show: (frame: StageCloseUp) => void
    done: () => void
  },
) {
  const { script } = hit
  let frame = 0
  let elapsed = 0
  let previous: number | null = null
  let held = false
  // Once the director chooses real footage, stay with it until the next highlight.
  let slow = !hit.twin || !options.allowOrbit()
  let cancelled = false
  const play = () =>
    void video.play().catch(error => {
      if (!cancelled && !options.paused() && error?.name !== 'AbortError') options.done()
    })
  const show = () =>
    options.show(
      closeUpAt(hit, video.currentTime, {
        ...(held && elapsed < HOLD_MS ? { impact: elapsed / HOLD_MS } : {}),
        ...(elapsed >= HOLD_MS ? { struck: true } : {}),
        ...(slow ? { slow } : {}),
      }),
    )
  function tick(now: number) {
    if (cancelled) return
    frame = requestAnimationFrame(tick)
    if (options.paused() || video.seeking) {
      previous = null
      return
    }
    const at = video.currentTime
    // Decide once, where the twin takes over. One that comes up later must not cut in, and one
    // that is lost leaves the same picture of the film behind.
    if (!options.allowOrbit() || (at >= script.twin && at < script.back && !options.canOrbit()))
      slow = true
    // A page that was asleep can find the film at its end, or even started over.
    if (at >= script.end || video.ended || at < script.start - MISSED_S) {
      cancelAnimationFrame(frame)
      options.done()
      return
    }
    if (!held && at >= script.decide) {
      held = true
      video.pause()
      holdFilm(video, hit)
      previous = now
    } else if (held && elapsed < HOLD_MS) {
      if (previous !== null) elapsed = Math.min(HOLD_MS, elapsed + now - previous)
      previous = now
      if (elapsed >= HOLD_MS) play()
    }
    followTempo(video, script, options.rates())
    show()
  }
  video.currentTime = script.start
  followTempo(video, script, options.rates())
  options.show(closeUpAt(hit, script.start, slow ? { slow } : {}))
  play()
  frame = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
  }
}
