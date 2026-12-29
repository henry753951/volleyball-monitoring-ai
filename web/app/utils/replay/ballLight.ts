/**
 * The light that flies with the ball. The way of the ball itself is a thin quiet line; its colour is
 * told by a light on it that begins at the ball and runs out behind it. At a hit the old light runs
 * out where it is and a new one leaves the hand, so two colours never meet in a cut. Film and courts
 * draw it with the same strokes, and everything follows the clock of the film.
 */
import { flightColor, type HitGroup } from './hitColors'

export interface FlightHit {
  at: number
  hit?: HitGroup
}
/** A place on the screen, and how many seconds ago the ball was there. */
export interface LitSpot {
  x: number
  y: number
  ago: number
}

const TAIL_S = 0.5
/** A ball whose speed was measured burns longer. */
const HOT_TAIL_S = 0.35
const CALMS_S = 0.7
const FADES_TO = 0.4
const TRACE = 0.14
const FLASH_S = 0.42
/** The light is made of whole strokes of different length: pieces side by side would show seams. */
const STROKES = 9
const CORE = '#fffbe6'

export const smooth = (share: number) => {
  const x = Math.min(1, Math.max(0, share))
  return x * x * (3 - 2 * x)
}
const between = (from: number, to: number, share: number) => from + (to - from) * share
/** A serve, an attack and a block shine; what keeps the ball in play has a softer light. */
const SHINES: ReadonlySet<HitGroup | undefined> = new Set(['serve', 'attack', 'block'])

/** 0 while the ball flies, 1 when the next hit is so long ago that the flight has calmed down. */
export function calmed(hits: readonly FlightHit[], index: number, now: number) {
  const next = hits[index + 1]
  return next ? smooth((now - next.at) / CALMS_S) : 0
}

/** How clearly a flight is still seen: every later hit takes some of it away, each in its own time. */
export function presence(hits: readonly FlightHit[], index: number, now: number) {
  let left = 1
  for (let later = index; later < hits.length - 1 && hits[later + 1]!.at <= now; later += 1)
    left *= between(1, FADES_TO, calmed(hits, later, now))
  return Math.max(TRACE, left)
}

function stroke(
  context: CanvasRenderingContext2D,
  spots: readonly LitSpot[],
  length: number,
  [color, width, alpha]: readonly [string, number, number],
) {
  const last = spots.findIndex(spot => spot.ago <= length)
  if (last < 0) return
  context.beginPath()
  const [before, first] = [spots[last - 1], spots[last]!]
  if (before) {
    // It ends between two places, so its end glides and does not jump from one to the next.
    const share = (before.ago - length) / Math.max(1e-6, before.ago - first.ago)
    context.moveTo(between(before.x, first.x, share), between(before.y, first.y, share))
  }
  for (const spot of spots.slice(last)) context.lineTo(spot.x, spot.y)
  context.globalAlpha = alpha
  context.strokeStyle = color
  context.lineWidth = width
  context.stroke()
}

/** The light on one flight, brightest at the ball. `heat` is 1 where the speed was just measured. */
export function drawLight(
  context: CanvasRenderingContext2D,
  spots: readonly LitSpot[],
  hit: HitGroup | undefined,
  { size, heat = 0, strength = 1 }: { size: number; heat?: number; strength?: number },
) {
  const strong = SHINES.has(hit)
  const tail = TAIL_S * (strong ? 1 : 0.6) + (strong ? HOT_TAIL_S * heat : 0)
  if (spots.length < 2 || spots.at(-1)!.ago > tail || strength <= 0) return
  const color = flightColor(hit)
  context.save()
  context.lineCap = context.lineJoin = 'round'
  for (let index = 1; index <= STROKES; index += 1) {
    const share = index / STROKES
    const length = tail * (1 - share) + tail * 0.06
    // Wide and faint, narrow and clear, and a white heart near the ball.
    if (strong) stroke(context, spots, length, [color, size * (1 + 1.6 * share), 0.05 * strength])
    stroke(context, spots, length, [color, size * (0.3 + 0.5 * share), 0.2 * strength])
    if (share > 0.45)
      stroke(context, spots, length, [CORE, size * 0.36 * share, (strong ? 0.17 : 0.08) * strength])
  }
  context.restore()
}

/** The quiet line behind a ball in the film, which is soon gone. */
export function drawThread(
  context: CanvasRenderingContext2D,
  spots: readonly LitSpot[],
  hit: HitGroup | undefined,
  { size, seconds }: { size: number; seconds: number },
) {
  if (spots.length < 2) return
  context.save()
  context.lineCap = context.lineJoin = 'round'
  for (let index = 1; index <= STROKES; index += 1)
    stroke(context, spots, (seconds * index) / STROKES, [flightColor(hit), size, 0.13])
  context.restore()
}

/** Two arcs that open around the ball at a hit. `t` runs from 0 to 1. */
export function impactFlash(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  t?: number,
) {
  if (t == null || t <= 0 || t >= 1 || !Number.isFinite(x + y)) return
  const open = 1 - (1 - t) ** 4
  ctx.save()
  ctx.translate(x, y)
  const scale = h / 1080
  ctx.scale(scale, scale)
  ctx.globalAlpha *= smooth(t / 0.08) * (1 - smooth((t - 0.32) / 0.68))
  ctx.rotate(t * 0.55)
  ctx.strokeStyle = '#fffbe2'
  ctx.lineWidth = 5 * (1 - t)
  for (const start of [0, Math.PI]) {
    ctx.beginPath()
    ctx.arc(0, 0, 26 + open * 23, start, start + 1.75)
    ctx.stroke()
  }
  ctx.restore()
}

/** Where in its flash a hit is; nothing for one that only keeps the ball in play. */
export const flashOf = (hit: FlightHit | undefined, now: number) =>
  hit && SHINES.has(hit.hit) ? (now - hit.at) / FLASH_S : undefined
