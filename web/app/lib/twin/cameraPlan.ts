/** The one camera move of a highlight, worked out as a whole before it begins.
 *
 * The camera knows where the ball will go. So it can set off a little earlier, never has to catch
 * up, and goes back nowhere: every picture is looked up in a path that is smooth from end to end. */
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { highlightTime } from '~/utils/replay/highlightScript'
import { ballPath } from './ballPath'
import { blockPair, framed, neutral, windowCentre, type Crop } from './framing'
import { glide, shot } from './graphics'
import { inFilm, lensAt } from './lensPath'
import { mix, type Edit } from './refine'
import { chunkAt, type BallFrames } from './tracks'

type Point = { x: number; y: number }
/** Pictures of the plan in a second of the show. */
const RATE = 60
const UNTRACKED_SIZE = 0.24
const CLOSEST = 3.1
/** The look goes from the hands over to the ball in this time. */
const HAND_OVER_S = 0.4
/** Half of the time over which the path is evened out: the camera is that much ahead as well. */
const EVEN_S = 0.42
/** Once the point is as good as over the camera only drifts: a dig must not pull it to and fro. */
const DRIFT_S = 1.1
/** The ball stays this far inside the picture, as a share of half its width and height. */
const INSIDE = 0.8

/** Evens a list out; the ends count on. */
function even(values: readonly number[], radius: number) {
  const reach = Math.floor(radius)
  const weights = Array.from(
    { length: 2 * reach + 1 },
    (_, i) => (1 - ((i - reach) / radius) ** 2) ** 3,
  )
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return values.map((_, at) => {
    let sum = 0
    for (let i = 0; i < weights.length; i++)
      sum += weights[i]! * values[Math.max(0, Math.min(values.length - 1, at + i - reach))]!
    return sum / total
  })
}
const lowest = (values: readonly number[], reach: number) =>
  values.map((_, at) => Math.min(...values.slice(Math.max(0, at - reach), at + reach + 1)))

/** Every picture of the show: the second of the film, and how far the hold has come. */
function timeline({ script }: Edit) {
  const steps: { at: number; held: number }[] = []
  const length = highlightTime(script, script.end, 1)
  const before = highlightTime(script, script.decide, 0)
  const after = highlightTime(script, script.decide, 1)
  let at = script.start
  for (let i = 0; i <= Math.ceil(length * RATE); i++) {
    const now = Math.min(length, i / RATE)
    if (now >= before && now <= after)
      steps.push({ at: script.decide, held: (now - before) / Math.max(0.001, after - before) })
    else {
      const held = now > after ? 1 : 0
      while (at < script.end && highlightTime(script, at, held) < now) at += 1 / 480
      steps.push({ at: Math.min(script.end, at), held })
    }
  }
  return steps
}

function plan(
  media: MotionMedia,
  edit: Edit,
  landing: Point | undefined,
  chunks: BallFrames | null | undefined,
  close: boolean,
): Crop[] {
  const { script, hitFrame, trackId, fps = 60 } = edit
  const wide = fps / 60
  const target =
    windowCentre(media, hitFrame, () => trackId, 4 * wide + 1) ??
    (edit.ball ? { ...edit.ball, size: UNTRACKED_SIZE } : null)
  if (!target) return []
  const pair = blockPair(media, edit, chunks)
  // Without a certain pair the footage still keeps both sides of the net.
  const block = pair ? null : edit.block
  const other = block && windowCentre(media, block.frame, () => block.trackId, 4 * wide + 1)
  const apart = other ? Math.abs(other.x - target.x) : 0
  if (other && apart < 0.5) {
    target.x = (target.x + other.x) / 2
    target.y = (target.y + other.y) / 2
    target.size += apart
  }
  const closest = Math.min(
    pair?.limit ?? Infinity,
    close
      ? Math.min(CLOSEST, Math.max(1.35, 0.48 / target.size))
      : Math.min(1.78, Math.max(1.18, 0.35 / target.size)),
  )
  const frameOf = (seconds: number) => hitFrame + (seconds - script.hit) * fps
  const steps = timeline(edit)
  const from = Math.max(0, Math.floor(frameOf(script.last)))
  const until = Math.min(media.frames.length - 1, Math.ceil(frameOf(script.dead)))
  const flown = ballPath(media, chunks, from, until)
  const ballAt = (frame: number): Point | null => {
    const place = Math.max(0, Math.min(flown.length - 1, frame - from))
    const [a, b] = [flown[Math.floor(place)], flown[Math.ceil(place)]]
    if (!a || !b) return a ?? b ?? null
    const share = place - Math.floor(place)
    return { x: mix(a.x, b.x, share), y: mix(a.y, b.y, share) }
  }
  const within = (point: Point) => ({
    x: Math.max(0.02, Math.min(0.98, point.x)),
    y: Math.max(0.02, Math.min(0.98, point.y)),
  })
  const leaves = highlightTime(script, script.last, 1)
  let last: Point = target
  const wish = steps.map(({ at, held }, i) => {
    const move = shot({
      ...edit,
      at,
      impact: held > 0 && held < 1 ? held : undefined,
      struck: held === 1,
    })
    const frame = frameOf(at)
    const body =
      windowCentre(media, Math.min(frame, hitFrame), () => trackId, 11 * wide + 1) ?? target
    const x = pair ? pair.x + pair.dx * (move.transfer - 0.5) * 0.16 : target.x
    const hands = { x: mix(body.x, x, move.lead), y: mix(body.y, pair?.y ?? target.y, move.lead) }
    const flying = held === 1 && at > script.last
    // Never seen, but it came down somewhere: the look goes there as evenly as it can.
    const guess = landing && {
      x: mix(target.x, landing.x, glide(move.flight)),
      y: mix(target.y, landing.y, glide(move.flight)),
    }
    const ball = flying ? (ballAt(frame) ?? guess ?? null) : null
    if (ball) last = within(ball)
    const over = flying ? glide((i / RATE - leaves) / HAND_OVER_S) : 0
    return {
      x: mix(hands.x, last.x, over),
      y: mix(hands.y, last.y, over),
      ball: ball && within(ball),
      close: move.approach * (1 - move.pullout),
      anchor: glide(Math.min(1, move.approach * 1.28)),
    }
  })
  const radius = EVEN_S * RATE
  const leave = highlightTime(script, script.back, 1)
  const path = (key: 'x' | 'y') => {
    const values = wish.map(item => item[key])
    const drift = even(values, DRIFT_S * RATE)
    return even(values, radius).map((value, i) =>
      mix(value, drift[i]!, glide((i / RATE - leave) / DRIFT_S)),
    )
  }
  const [xs, ys] = [path('x'), path('y')]
  // Only as close as the ball allows; the camera knows it before the ball is there.
  const room = wish.map(({ ball, close }, i) => {
    const wanted = Math.exp(Math.log(closest) * close)
    if (!ball) return wanted
    const off = Math.max(Math.abs(ball.x - xs[i]!), Math.abs(ball.y - ys[i]!), 0.001)
    return Math.max(1, Math.min(wanted, (0.5 * INSIDE) / off))
  })
  const calm = Math.round(radius)
  const zooms = even(lowest(room, calm).map(Math.log), calm).map(Math.exp)
  const edge = (i: number) => glide(Math.min(1, Math.min(i, steps.length - 1 - i) / (0.3 * RATE)))
  return wish.map(({ anchor }, i) => {
    const zoom = Math.exp(Math.log(zooms[i]!) * edge(i))
    return framed(mix(0.5, xs[i]!, anchor), mix(0.5, ys[i]!, anchor), zoom)
  })
}

const plans = new WeakMap<object, { crops: Crop[]; pieces: number; begun: boolean }>()
/** How many pieces of the analysis the move goes through, and how many of them are here. */
function piecesOf({ script, hitFrame, fps = 60 }: Edit, chunks: BallFrames | null | undefined) {
  let count = 0
  for (let at = script.last; at <= script.dead; at += 0.25)
    if (chunkAt(chunks, Math.round(hitFrame + (at - script.hit) * fps))) count++
  return count
}

/** A place that never moves, near everything that is looked at: the tape in the middle of the net. */
const STILL = [9, 4.5, 2.43] as const
/**
 * In slow motion one picture of the film stands for several of the screen, while the camera that
 * took it was turning. The part that is shown moves on in between, so the hall glides by instead
 * of going in steps.
 */
export function steadied(
  crop: Crop,
  media: MotionMedia,
  chunks: BallFrames | null | undefined,
  shown: number,
  at: number,
): Crop {
  if (Math.abs(at - shown) < 0.001) return crop
  const [is, should] = [lensAt(media, chunks, shown), lensAt(media, chunks, at)]
  if (!is || !should) return crop
  const aspect = media.width / media.height
  const [a, b] = [inFilm(is, STILL, aspect), inFilm(should, STILL, aspect)]
  const [x, y] = [a.x - b.x, a.y - b.y]
  // That much in one picture is a cut, or lines that were found wrong.
  if (!(Math.hypot(x, y) < 0.06)) return crop
  const half = 0.5 / crop.zoom
  const keep = (value: number) => Math.max(half, Math.min(1 - half, value))
  return { x: keep(crop.x + x), y: keep(crop.y + y), zoom: crop.zoom }
}

/** The part of the film that is seen at a moment of the highlight. */
export function rallyCrop(
  media: MotionMedia,
  edit: Edit,
  landing?: Point,
  chunks?: BallFrames | null,
  /** On a small page the camera keeps further away. */
  close = true,
): Crop {
  const { script } = edit
  const held = edit.impact ?? (edit.struck ? 1 : 0)
  const now = highlightTime(script, edit.at, edit.at > script.decide ? 1 : held)
  let known = plans.get(script)
  // More of the analysis may arrive before the move begins. Once it runs, it runs as planned.
  if (!known || (!known.begun && known.pieces < piecesOf(edit, chunks))) {
    known = {
      crops: plan(media, edit, landing, chunks, close),
      pieces: piecesOf(edit, chunks),
      begun: false,
    }
    plans.set(script, known)
  }
  if (now > 0.15) known.begun = true
  const { crops } = known
  const place = Math.max(0, Math.min(crops.length - 1, now * RATE))
  const [a, b] = [crops[Math.floor(place)], crops[Math.ceil(place)]]
  if (!a || !b) return neutral
  const share = place - Math.floor(place)
  return { x: mix(a.x, b.x, share), y: mix(a.y, b.y, share), zoom: mix(a.zoom, b.zoom, share) }
}
