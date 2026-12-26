import type { CoachRallyReplay } from '~/lib/coachDomain'
import { courtSpot } from '~/lib/courtCamera'
import { replayBallEventKindLabel } from './replayBallEventPresentation'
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
 * The few pictures right after the hit are too blurred for that. On serves, which are measured in
 * both ways, the two agree to about a tenth.
 */
export function flightKmh(from: Place, to: Place & { z: number }, seconds: number): number | null {
  const flat = Math.hypot(to.x - from.x, to.y - from.y)
  if (seconds < TIMES.from || seconds > TIMES.to || flat < SHORTEST_M) return null
  // It has to come over the net.
  if (from.x * to.x > 0) return null
  const kmh = Math.round((Math.hypot(flat, HAND_M - to.z) / seconds) * 3.6)
  return kmh >= SENSIBLE.from && kmh <= SENSIBLE.to ? kmh : null
}

/** The speed of every serve and attack that can be told, by its key point. */
export function hitSpeeds(replay: CoachRallyReplay | null): Map<string, number> {
  const speeds = new Map<string, number>()
  const analysis = replay?.analysis
  if (!analysis) return speeds
  const events = analysis.contact_events.toSorted(
    (left, right) => Number(left.anchor_time_us) - Number(right.anchor_time_us),
  )
  events.forEach((event, index) => {
    const kind = replayBallEventKindLabel(events, event)
    if (kind === '發球') {
      const evidence = event.detection_evidence as {
        ball_3d?: { speed_after_mps?: number }
      } | null
      const kmh = eventSpeedKmh({
        ball_3d: { height_m: null, speed_mps: evidence?.ball_3d?.speed_after_mps ?? null },
      })
      if (kmh) speeds.set(event.key_point_id, kmh)
      return
    }
    const stood = event.actors[0]?.court_pos
    if (kind !== '殺球' || !stood) return
    const at = Number(event.anchor_time_us) / 1_000_000
    const next = events[index + 1]
    if (next && replayBallEventKindLabel(events, next) === '攔網') return
    const landing = next ? null : ballRoute(replay)?.landing
    const reached = next?.actors[0]?.court_pos
    const end = reached
      ? { ...courtSpot(reached), z: DIG_M, at: Number(next!.anchor_time_us) / 1_000_000 }
      : landing && { x: landing.x, y: landing.y, z: 0.1, at: landing.at }
    const kmh = end && flightKmh(courtSpot(stood), end, end.at - at)
    if (kmh) speeds.set(event.key_point_id, kmh)
  })
  return speeds
}
