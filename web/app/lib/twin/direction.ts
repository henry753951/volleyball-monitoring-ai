import type { MotionMedia } from '~/utils/replay/motionLayers'
import { HALF_LENGTH, HALF_WIDTH, type CourtCamera } from '../court/courtCamera'
import { aimAt, flight, type Point } from './director'
import { ease, mix, type Contact } from './refine'

/**
 * The virtual court filmed the way a director covers a rally: low behind the server, over to the
 * receivers, in behind the attacker while the ball goes up, after the ball to the floor and then
 * close to the player who made the point. The whole way is planned ahead from the clip, so
 * a pause, a jump or slow motion shows the same picture. The ball and whoever plays it never
 * leave the picture: where a shot is too tight for them the camera has moved back in time.
 */
interface Key {
  frame: number
  turn: number
  height: number
  near: number
}
interface Cue extends Point {
  frame: number
  trackId: number | null
  kind: 'serve' | 'receive' | 'set' | 'attack' | 'block' | 'other'
  /** Which half of the court: -1 is the left one. */
  side: -1 | 1
}
interface Way {
  key: string
  frames: (Required<Pick<CourtCamera, 'turn' | 'height' | 'distance'>> & { look: Point })[]
}

/** Each touch has its own place for the camera: degrees around, degrees up and metres away. */
const SHOTS: Record<Cue['kind'], { turn: number; height: number; near: number }> = {
  serve: { turn: 62, height: 14, near: 10 },
  receive: { turn: -20, height: 16, near: 10 },
  set: { turn: 12, height: 13, near: 9.3 },
  attack: { turn: 46, height: 12, near: 8.4 },
  block: { turn: -40, height: 12, near: 8.4 },
  other: { turn: -12, height: 16, near: 10 },
}
const OPENING = { turn: 54, height: 9, near: 8 }
const CLOSE = { height: 9, near: 7 }
const CLOSE_TURNS = [34, 14, -14, -34, -52]
const FOCAL = 1700
const FARTHEST = 32
/** Room left at the edges of the picture, as shares of it. */
const SAFE = { side: 0.07, top: 0.1, bottom: 0.1 }
const MIDDLE = 0.53
const TURN_S = 0.95
const LOOK_S = 0.8
const ROOM_S = 0.55
const BRIDGE_S = 1
/** A ball this far outside is lost; the picture goes back to the players. */
const GONE_M = 3
const POST_Y = -5.4
const POST_ROOM_M = 5
/** So long around a touch the player belongs to the picture as much as the ball. */
const BEFORE_S = 0.5
const AFTER_S = 0.25
const CENTRED = 0.7

const KINDS: [Cue['kind'], RegExp][] = [
  ['serve', /^serv/],
  ['receive', /^(receiv|recept|dig|pass)/],
  ['set', /^set/],
  ['attack', /^(attack|spik)/],
  ['block', /^block/],
]
const kindOf = (group: string | undefined) =>
  KINDS.find(([, name]) => name.test(group ?? ''))?.[0] ?? 'other'
const blend = (a: Point, b: Point, t: number): Point => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
})
const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!

/** An even average over a time around every frame; the ends count on. */
function smooth(values: readonly number[], radius: number) {
  const reach = Math.max(1, Math.round(radius))
  const weights = Array.from(
    { length: 2 * reach + 1 },
    (_, i) => Math.max(0, 1 - ((i - reach) / (reach + 1)) ** 2) ** 2,
  )
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const last = values.length - 1
  return values.map((_, at) => {
    let sum = 0
    for (let i = 0; i < weights.length; i++)
      sum += weights[i]! * values[Math.min(last, Math.max(0, at + i - reach))]!
    return sum / total
  })
}
/** The largest value around every frame, so that an average of it is never below the value there. */
function widest(values: readonly number[], radius: number) {
  const reach = Math.max(1, Math.round(radius))
  return values.map((_, at) => {
    let most = 0
    for (let i = Math.max(0, at - reach); i <= Math.min(values.length - 1, at + reach); i++)
      most = Math.max(most, values[i]!)
    return most
  })
}

/** Where a player stands; short gaps are filled from the frames beside them. */
function placeOf(media: MotionMedia, trackId: number | null, frame: number, reach: number) {
  if (trackId === null) return null
  for (let off = 0; off <= reach; off++)
    for (const at of off ? [frame - off, frame + off] : [frame]) {
      const place = aimAt(media.frames[at]?.people.find(p => p.id === trackId)?.ground)
      if (place) return { ...place, z: 0 }
    }
  return null
}

function cuesOf(media: MotionMedia, hits: readonly Contact[], balls: readonly (Point | null)[]) {
  const cues: Cue[] = []
  for (const { frame, trackId, group } of [...hits].sort((a, b) => a.frame - b.frame)) {
    if (!media.frames[frame] || cues.at(-1)?.frame === frame) continue
    const seen = [-3, 0, 3].flatMap(off => placeOf(media, trackId, frame + off, 4) ?? [])
    const actor = seen.length
      ? { x: middle(seen.map(p => p.x)), y: middle(seen.map(p => p.y)), z: 1.2 }
      : null
    const ball = balls[frame]
    const at = actor ?? ball
    if (!at) continue
    cues.push({
      ...at,
      z: Math.max(1.2, Math.min(3, ball?.z ?? 1.2)),
      frame,
      trackId: actor ? trackId : null,
      kind: kindOf(group),
      side: at.x < 0 ? -1 : 1,
    })
  }
  return cues
}

/** Every stretch without a ball is crossed evenly, unless it is so long that nobody knows. */
function bridged(balls: readonly (Point | null)[], most: number) {
  const path = [...balls]
  let from = -1
  path.forEach((ball, at) => {
    if (!ball) return
    if (from >= 0 && at - from > 1 && at - from <= most)
      for (let i = from + 1; i < at; i++)
        path[i] = blend(path[from]!, ball, (i - from) / (at - from))
    from = at
  })
  return path
}

/** The side from which nobody stands in front of the player who made the point. */
function openSide(media: MotionMedia, star: Point, id: number | null, frame: number, side: number) {
  const people = (media.frames[frame]?.people ?? []).flatMap(person => {
    const place = person.id === id ? null : aimAt(person.ground)
    return place ? [place] : []
  })
  const clear = (turn: number) => {
    const angle = (turn * Math.PI) / 180
    const [towardX, towardY] = [Math.sin(angle), -Math.cos(angle)]
    let least = 1.4
    // Across the net its posts and the tape would stand right in front of the lens.
    const camera = star.x + towardX * CLOSE.near
    if (star.x * camera < 0 || Math.abs(camera) < 0.8) least = 0.5
    for (const place of people) {
      const [x, y] = [place.x - star.x, place.y - star.y]
      const ahead = x * towardX + y * towardY
      if (ahead > 0.3 && ahead < CLOSE.near)
        least = Math.min(least, Math.abs(x * towardY - y * towardX))
    }
    return least
  }
  return CLOSE_TURNS.map(turn => -side * turn).reduce((best, turn) =>
    clear(turn) > clear(best) + 0.15 ? turn : best,
  )
}

function planned(
  media: MotionMedia,
  hits: readonly Contact[],
  w: number,
  h: number,
  zoom: boolean,
  fps: number,
): Way['frames'] {
  const count = media.frames.length
  const balls = bridged(flight(media).map(aimAt), BRIDGE_S * fps)
  const cues = cuesOf(media, hits, balls)
  if (!cues.length && !balls.some(Boolean)) return []
  const closer = zoom ? 0.84 : 1

  const keys: Key[] = []
  const first = cues[0]
  const last = cues.at(-1)
  if (first?.kind === 'serve' && first.frame > 0.5 * fps)
    keys.push({ ...OPENING, frame: 0, turn: first.side * OPENING.turn })
  for (const cue of cues) {
    const shot = SHOTS[cue.kind]
    keys.push({ ...shot, frame: cue.frame, turn: cue.side * shot.turn })
  }
  // The ball stays the subject until it has come down, then the player who decided the rally is.
  const star =
    cues.slice(-3).findLast(cue => ['serve', 'attack', 'block'].includes(cue.kind)) ?? last
  let over = count
  if (last) {
    const down = balls.findIndex(
      (ball, at) =>
        at > last.frame + 0.1 * fps &&
        !!ball &&
        (ball.z < 0.3 ||
          Math.abs(ball.x) > HALF_LENGTH + GONE_M ||
          Math.abs(ball.y) > HALF_WIDTH + GONE_M),
    )
    const until = down < 0 ? last.frame + 1.1 * fps : Math.min(down, last.frame + 1.6 * fps)
    over = Math.round(until + 0.2 * fps)
    keys.push({ ...keys.at(-1)!, frame: over, near: SHOTS.other.near })
  }
  const starAt =
    star && placeOf(media, star.trackId, Math.min(count - 1, over + Math.round(fps)), 40)
  if (star && starAt && over < count)
    keys.push({
      ...CLOSE,
      frame: over + Math.round(1.3 * fps),
      turn: openSide(
        media,
        starAt,
        star.trackId,
        Math.min(count - 1, over + Math.round(fps)),
        starAt.x < 0 ? -1 : 1,
      ),
    })

  /** Who has to be in the picture at a frame, with the places that must not be cut off. */
  const subjects = (at: number) => {
    const spots: Point[] = []
    const ball = at < over ? balls[at] : null
    if (ball) for (const off of [-0.25, 0.25]) spots.push({ ...ball, z: Math.max(0, ball.z + off) })
    for (const { frame, trackId, kind } of cues) {
      if (
        at < frame - BEFORE_S * fps ||
        at > (frame === last?.frame ? over : frame + AFTER_S * fps)
      )
        continue
      const place = placeOf(media, trackId, at, 12)
      if (!place) continue
      const top = kind === 'attack' || kind === 'block' || kind === 'serve' ? 3.1 : 2
      for (const x of [-0.45, 0.45])
        for (const z of [0, top]) spots.push({ x: place.x + x, y: place.y, z })
    }
    return spots
  }
  const turns: number[] = []
  const heights: number[] = []
  const nears: number[] = []
  const looks: Point[] = []
  let key = 0
  let cue = 0
  let known: Point = first ?? balls.find(Boolean)!
  for (let at = 0; at < count; at++) {
    while (key < keys.length && keys[key]!.frame <= at) key++
    while (cue < cues.length && cues[cue]!.frame <= at) cue++
    const from = keys[key - 1] ?? keys[key] ?? { ...SHOTS.other, frame: 0, turn: 0 }
    const to = keys[key] ?? from
    const share = to === from ? 0 : ease((at - from.frame) / Math.max(1, to.frame - from.frame))
    turns.push(mix(from.turn, to.turn, share))
    heights.push(mix(from.height, to.height, share))
    nears.push(mix(from.near, to.near, share) * closer)

    const [before, next] = [cues[cue - 1], cues[cue]]
    const player =
      before && next
        ? blend(before, next, ease((at - before.frame) / (next.frame - before.frame)))
        : (before ?? next)
    const ball = at < over ? balls[at] : null
    const live =
      ball && player
        ? { ...blend(player, ball, 0.5), z: Math.min(3.4, Math.max(1.3, 0.5 * ball.z + 0.5)) }
        : (ball ?? player)
    const person = starAt && at >= over - 0.3 * fps ? placeOf(media, star!.trackId, at, 20) : null
    const after = ease((at - over + 0.3 * fps) / (1.2 * fps))
    if (live) {
      const spots = subjects(at)
      const centre = (axis: keyof Point) => {
        const values = spots.map(spot => spot[axis])
        return (Math.min(...values) + Math.max(...values)) / 2
      }
      known = spots.length
        ? blend(live, { x: centre('x'), y: centre('y'), z: centre('z') }, CENTRED)
        : live
    }
    looks.push(person ? blend(known, { ...person, z: 1.15 }, after) : known)
  }

  const lookX = smooth(
    looks.map(p => p.x),
    LOOK_S * fps,
  )
  const lookY = smooth(
    looks.map(p => p.y),
    LOOK_S * fps,
  )
  const lookZ = smooth(
    looks.map(p => p.z),
    LOOK_S * fps,
  )
  const turn = smooth(turns, TURN_S * fps)
  const height = smooth(heights, TURN_S * fps)

  const room = nears.map((near, at) => {
    const [angle, up] = [(turn[at]! * Math.PI) / 180, (height[at]! * Math.PI) / 180]
    const [sinTurn, cosTurn, sinUp, cosUp] = [
      Math.sin(angle),
      Math.cos(angle),
      Math.sin(up),
      Math.cos(up),
    ]
    let needed = near
    for (const spot of subjects(at)) {
      const [x, y, z] = [spot.x - lookX[at]!, spot.y - lookY[at]!, spot.z - lookZ[at]!]
      const toward = x * sinTurn * cosUp - y * cosTurn * cosUp + z * sinUp
      const right = Math.abs(x * cosTurn + y * sinTurn)
      const above = -x * sinTurn * sinUp + y * cosTurn * sinUp + z * cosUp
      const tall = above > 0 ? MIDDLE - SAFE.top : 1 - MIDDLE - SAFE.bottom
      needed = Math.max(
        needed,
        toward + (right * FOCAL) / (w * (0.5 - SAFE.side)),
        toward + (Math.abs(above) * FOCAL) / (h * tall),
      )
    }
    // The near post must not pass right in front of the lens: then the camera stays behind it.
    const [postX, postY, postZ] = [-lookX[at]!, POST_Y - lookY[at]!, 1.2 - lookZ[at]!]
    const post = postX * sinTurn * cosUp - postY * cosTurn * cosUp + postZ * sinUp
    const aside = Math.abs(postX * cosTurn + postY * sinTurn)
    const ahead = needed - post
    if (aside < 3 && ahead > -0.5 && ahead < POST_ROOM_M) needed = post + POST_ROOM_M
    return Math.min(FARTHEST, needed)
  })
  const distance = smooth(widest(room, ROOM_S * fps), ROOM_S * fps)
  return distance.map((value, at) => ({
    turn: turn[at]!,
    height: height[at]!,
    distance: value,
    look: { x: lookX[at]!, y: lookY[at]!, z: lookZ[at]! },
  }))
}

const ways = new WeakMap<MotionMedia['frames'], Way[]>()
const KEPT = 4

/** The camera at a moment of the clip; null when neither the ball nor a touch is known. */
export function directedCamera(
  media: MotionMedia,
  frameTime: number,
  hits: readonly Contact[],
  w: number,
  h: number,
  zoom: boolean,
  fps: number,
): CourtCamera | null {
  const key = [
    media.frames.length,
    (w / h).toFixed(2),
    h > w,
    zoom,
    fps.toFixed(1),
    ...hits.map(hit => `${hit.frame}_${hit.trackId}_${hit.group}`),
  ].join()
  const known = ways.get(media.frames) ?? []
  let way = known.find(item => item.key === key)
  if (!way) {
    // The size only counts through its shape: every length is measured on the same picture.
    way = { key, frames: planned(media, hits, w, h, zoom, fps) }
    ways.set(media.frames, [way, ...known].slice(0, KEPT))
  }
  const last = way.frames.length - 1
  if (last < 0) return null
  const at = Math.min(last, Math.max(0, frameTime))
  const [a, b] = [way.frames[Math.floor(at)]!, way.frames[Math.min(last, Math.floor(at) + 1)]!]
  const share = at - Math.floor(at)
  return {
    turn: mix(a.turn, b.turn, share),
    height: mix(a.height, b.height, share),
    distance: mix(a.distance, b.distance, share),
    look: blend(a.look, b.look, share),
    screenX: w / 2,
    screenY: h * MIDDLE,
    light: 1,
  }
}
