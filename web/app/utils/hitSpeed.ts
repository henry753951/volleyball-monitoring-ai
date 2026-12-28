import { replayContacts } from './replayFlight'
import type { CoachRallyReplay, ReplayContactEvent } from '~/lib/coachDomain'
import { courtSpot } from '~/lib/courtCamera'
import { replayBallEventKindKey } from './replayBallEventPresentation'
import { ballRoute } from './stageBallRoute'
import { eventSpeedKmh } from './stagePresentation'

/** Where an attack is hit, where it is dug, and where it lies. */
const HAND_M = 2.8
const DIG_M = 0.7
/** Shorter is a tip or a ball off the block; its place is not known well enough for a speed. */
const SHORTEST_M = 4.5
const TIMES = { from: 0.2, to: 0.8 }
const SENSIBLE = { from: 30, to: 125 }

interface Place {
  x: number
  y: number
}
/**
 * The speed of an attack from its way and its time: from the hand to the next touch or the floor.
 * Use only when no launch speed is available from the Mono flight.
 */
export function flightKmh(from: Place, to: Place & { z: number }, seconds: number): number | null {
  const flat = Math.hypot(to.x - from.x, to.y - from.y)
  if (seconds < TIMES.from || seconds > TIMES.to || flat < SHORTEST_M) return null
  // It has to come over the net.
  if (from.x * to.x > 0) return null
  const kmh = Math.round((Math.hypot(flat, HAND_M - to.z) / seconds) * 3.6)
  return kmh >= SENSIBLE.from && kmh <= SENSIBLE.to ? kmh : null
}

/** Mono fits velocity over the first 120 ms after contact. A block can end that flight sooner. */
const LAUNCH_S = 0.12
type Sample = [number, number, number, number]

/** The replay carries a decimated track with millisecond timestamps. Keep only a continuous
 * outgoing arc with at least three observations, never the next player's contact or rebound. */
function outgoingMps(track: readonly Sample[], at: number, nextAt: number) {
  const points: Sample[] = []
  for (const point of track) {
    const [t] = point
    if (t <= at + 0.001) continue
    if (t > at + LAUNCH_S || t >= nextAt - 0.001) break
    if (t - (points.at(-1)?.[0] ?? at) > 0.05) break
    points.push(point)
  }
  if (points.length < 3) return null
  const [t0, x0, y0, z0] = points[0]!
  const [t1, x1, y1, z1] = points.at(-1)!
  const seconds = t1 - t0
  if (seconds < 0.06) return null
  const vx = (x1 - x0) / seconds,
    vy = (y1 - y0) / seconds,
    vz = (z1 - z0) / seconds
  // A sharp change of direction or a track jump is not a single flight.
  for (const [t, x, y, z] of points) {
    const dt = t - t0
    if (Math.hypot(x - x0 - vx * dt, y - y0 - vy * dt, z - z0 - vz * dt) > 0.2) return null
  }
  return Math.hypot(vx, vy, vz)
}

function launchKmh(
  event: ReplayContactEvent,
  at: number,
  nextAt: number,
  track: readonly Sample[],
) {
  const evidence = event.detection_evidence as { ball_3d?: { speed_after_mps?: number } } | null
  const measured = evidence?.ball_3d?.speed_after_mps
  const kmh = (speed: number | null) =>
    eventSpeedKmh({
      ball_3d: { height_m: null, speed_mps: speed },
    })
  if (nextAt > at + LAUNCH_S && typeof measured === 'number') {
    const speed = kmh(measured)
    if (speed) return speed
  }
  return kmh(outgoingMps(track, at, nextAt))
}

/** The speed of every serve and attack that can be told, by its key point. */
export function hitSpeeds(
  replay: CoachRallyReplay | null,
  contacts?: ReplayContactEvent[],
): Map<string, number> {
  const speeds = new Map<string, number>()
  const analysis = replay?.analysis
  if (!analysis) return speeds
  const events = (contacts ?? replayContacts(analysis)).toSorted(
    (left, right) => Number(left.anchor_time_us) - Number(right.anchor_time_us),
  )
  events.forEach((event, index) => {
    const kind = replayBallEventKindKey(events, event)
    if (kind !== 'serve' && kind !== 'spike') return
    const at = Number(event.anchor_time_us) / 1_000_000
    const next = events[index + 1]
    const nextAt = next ? Number(next.anchor_time_us) / 1_000_000 : Infinity
    const launch = launchKmh(event, at, nextAt, analysis.ball_track ?? [])
    if (launch) speeds.set(event.key_point_id, launch)
    if (launch || kind === 'serve' || (next && replayBallEventKindKey(events, next) === 'block'))
      return
    const stood = event.actors[0]?.court_pos
    if (!stood) return
    const landing = next ? null : ballRoute(replay)?.landing
    const reached = next?.actors[0]?.court_pos
    const end = reached
      ? { ...courtSpot(reached), z: DIG_M, at: nextAt }
      : landing && { x: landing.x, y: landing.y, z: 0.1, at: landing.at }
    const kmh = end && flightKmh(courtSpot(stood), end, end.at - at)
    if (kmh) speeds.set(event.key_point_id, kmh)
  })
  return speeds
}
