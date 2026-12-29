/** One highlight, step by step, in seconds of the film. The tempo, the footage and the twin read it. */
export interface HighlightScript {
  /** The set, or about a second before the hit. */
  start: number
  /** Around take-off the film slows down. */
  slow: number
  /** The twin takes over. */
  twin: number
  hit: number
  /** The block that follows at once, or the hit itself. */
  last: number
  /** The contact that decides the point: the only one that is held. */
  decide: number
  /** The film takes over again. */
  back: number
  /** The ball is on the floor, or the film ends. */
  dead: number
  end: number
}
export interface HighlightRates {
  slow: number
  real: number
}
/** How long the deciding contact stands still. */
export const HOLD_MS = 600
export const SLOW_RATE = 0.4
/** The twin and the film change over a short dissolve, in seconds of the show. */
export const DISSOLVE_S = 0.25

const LEAD_S = 1
const LONGEST_LEAD_S = 1.7
const BEFORE_SET_S = 0.2
const TAKE_OFF_S = 0.45
const TWIN_S = 0.2
/** The turn back takes as long as the turn before it, so the camera never hurries after the ball. */
const RETURN_S = 0.5
const AFTER_DEAD_S = 1.2
/** A film that stops sooner than this after the hit stays slow, so the ball can be followed. */
const SHORT_FILM_S = 1.6
/** However close the two contacts are, the way of the ball between them can be seen. */
const PASSAGE_S = 0.5
const SLOWEST = 0.08

export function planHighlight(at: {
  hit: number
  block?: number
  blockWins?: boolean
  set?: number
  dead: number
  film: number
}): HighlightScript {
  const { hit } = at
  const last = at.block ?? hit
  const end = Math.min(at.film, Math.max(at.dead, last) + AFTER_DEAD_S)
  const lead = at.set === undefined ? LEAD_S : hit - at.set + BEFORE_SET_S
  const start = Math.max(0, hit - Math.min(LONGEST_LEAD_S, Math.max(LEAD_S, lead)))
  return {
    start,
    slow: Math.max(start, hit - TAKE_OFF_S),
    twin: Math.max(start, hit - TWIN_S),
    hit,
    last,
    decide: at.blockWins ? last : hit,
    back: last + Math.min(RETURN_S, Math.max(0, end - last) / 2),
    dead: Math.min(end, Math.max(at.dead, last)),
    end,
  }
}

const mix = (from: number, to: number, t: number) => from + (to - from) * t
function ramp(at: number, from: number, to: number) {
  if (to <= from) return at < to ? 0 : 1
  const t = Math.max(0, Math.min(1, (at - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** The speed of the film: normal, slow around the contact, slower from the spike to its block. */
export function tempoAt(script: HighlightScript, at: number, rates: HighlightRates) {
  const { slow, hit, last, back, end } = script
  const real = Math.min(1, rates.real)
  const calm = Math.min(rates.slow, real)
  const close = last > hit ? Math.min(calm, Math.max(SLOWEST, (last - hit) / PASSAGE_S)) : calm
  if (at <= hit)
    return at < hit - 0.06
      ? mix(real, calm, ramp(at, slow, slow + 0.12))
      : mix(calm, close, ramp(at, hit - 0.06, hit))
  if (at <= last) return close
  return at < back
    ? mix(close, calm, ramp(at, last, last + 0.06))
    : end - last < SHORT_FILM_S
      ? calm
      : mix(calm, real, ramp(at, back, back + 0.35))
}

const STEP_S = 1 / 240
const tables = new WeakMap<HighlightScript, number[]>()
function table(script: HighlightScript) {
  let sums = tables.get(script)
  if (!sums) {
    sums = [0]
    const rates = { slow: SLOW_RATE, real: 1 }
    for (let at = script.start; at < script.end; at += STEP_S)
      sums.push(sums.at(-1)! + STEP_S / tempoAt(script, at + STEP_S / 2, rates))
    tables.set(script, sums)
  }
  return sums
}
/**
 * Seconds of the show from its start. The camera runs on it, so neither a change of tempo nor the
 * hold can jolt a move, and the same picture of the film always has the same camera.
 */
export function highlightTime(
  script: HighlightScript,
  at: number,
  held = at > script.decide ? 1 : 0,
) {
  const sums = table(script)
  const place = (Math.max(script.start, Math.min(script.end, at)) - script.start) / STEP_S
  const index = Math.min(sums.length - 1, Math.floor(place))
  const next = sums[index + 1] ?? sums[index]!
  return mix(sums[index]!, next, place - index) + (held * HOLD_MS) / 1_000
}
