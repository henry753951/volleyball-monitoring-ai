import { replayContacts } from './replayFlight'
import type { CoachRallyReplay, ReplayContactEvent } from '~/lib/coach/coachDomain'
import { HALF_LENGTH, HALF_WIDTH, courtSpot } from '~/lib/court/courtCamera'
import { replayBallEventKindKey } from './replayBallEventPresentation'
import { ballRoute } from '../stage/stageBallRoute'
import { eventSpeedKmh } from '../stage/stagePresentation'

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

export interface SpeedReading {
  kmh: number
  /** Actual measured points used for the fit. An endpoint estimate has no sampled arc. */
  samples: Sample[]
  inFlight?: boolean
}

const toKmh = (speed: number) => eventSpeedKmh({ ball_3d: { height_m: null, speed_mps: speed } })

/** How long the measured stretch of a fast ball glows, and how long it takes to go out. */
const ARC_HOT_S = 0.3
const ARC_COOLS_S = 0.7
/** How bright the measured stretch is, from 1 down to 0, at one moment of the film. */
export function arcHeat(samples: readonly Sample[] | undefined, at: number) {
  const last = samples?.at(-1)
  if (!last || at < samples![0]![0]) return 0
  const cooled = Math.min(1, Math.max(0, (at - last[0] - ARC_HOT_S) / ARC_COOLS_S))
  return 1 - cooled * cooled * (3 - 2 * cooled)
}

/** Fit a velocity vector, not the sum of noisy frame-to-frame distances. */
function velocity(points: Sample[]) {
  if (points.length < 3 || points.at(-1)![0] - points[0]![0] < 0.032) return null
  const mean = points.reduce((sum, p) => sum + p[0], 0) / points.length
  const variance = points.reduce((sum, p) => sum + (p[0] - mean) ** 2, 0)
  const v = ([1, 2, 3] as const).map(
    axis => points.reduce((sum, p) => sum + (p[0] - mean) * p[axis], 0) / variance,
  )
  const speed = Math.hypot(...v)
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!
    const dt = b[0] - a[0]
    if (dt < 0.005 || dt > 0.05) return null
    const error = Math.hypot(...v.map((value, j) => b[j + 1]! - a[j + 1]! - value * dt))
    if (error > 0.045 + 0.22 * speed * dt) return null
  }
  return toKmh(speed)
}

function launch(
  event: ReplayContactEvent,
  at: number,
  nextAt: number,
  track: readonly Sample[],
  attack: boolean,
): SpeedReading | null {
  const evidence = event.detection_evidence as {
    ball_3d?: {
      speed_after_mps?: number | null
      speed_method?: string
      /** Seconds after the hit, metres along and across the court, height. */
      speed_path?: Sample[]
      height_m?: number
      court_pos?: { x: number; y: number }
    }
  } | null
  const ball = evidence?.ball_3d
  // Measured on the film, frame by frame. The smooth 3D path below is only for older analyses.
  if (ball?.speed_method === 'sight_lines_v1') {
    const kmh = typeof ball.speed_after_mps === 'number' ? toKmh(ball.speed_after_mps) : null
    if (attack || kmh)
      return kmh
        ? {
            kmh,
            samples: (ball.speed_path ?? []).map(([after, x, y, z]) => [at + after, x, y, z]),
          }
        : null
  }
  const measured =
    typeof ball?.speed_after_mps === 'number' && nextAt > at + LAUNCH_S
      ? toKmh(ball.speed_after_mps)
      : null
  const points: Sample[] = []
  // Only look for a delayed hand contact within the first 100 ms. Never cross another touch.
  for (const point of track) {
    const t = point[0]
    if (t < at - 0.001) continue
    if (t > at + 0.22 || t >= nextAt - 0.001 || t - (points.at(-1)?.[0] ?? at) > 0.05) break
    points.push(point)
  }
  // When the track has been thinned, the contact itself can supply the third observation.
  const first = points[0]
  if (
    points.length < 3 &&
    first &&
    first[0] - at >= 0.012 &&
    ball?.court_pos &&
    ball.height_m != null
  ) {
    points.unshift([
      at,
      ball.court_pos.x * 2 * HALF_LENGTH,
      ball.court_pos.y * 2 * HALF_WIDTH,
      ball.height_m,
    ])
  }
  const initial = points.filter(p => p[0] <= at + LAUNCH_S)
  if (attack) {
    // A set may still be in the measurement window. Accept a later launch only after
    // a sustained change toward the net, starting on the hitter's own half.
    for (let i = 1; i + 3 < points.length; i++) {
      const start = points[i]!,
        previous = points[i - 1]!
      if (start[0] - at > 0.101) break
      const samples = points.slice(i, i + 4)
      const end = samples[3]!
      if ((start[1] - HALF_LENGTH) * (end[1] - start[1]) >= 0 || Math.abs(end[1] - start[1]) < 0.65)
        continue
      const incoming =
        Math.hypot(start[1] - previous[1], start[2] - previous[2], start[3] - previous[3]) /
        (start[0] - previous[0])
      const kmh = velocity(samples)
      if (kmh && kmh >= 30 && kmh > incoming * 3.6 * 1.23 && (!measured || kmh > measured * 1.12))
        return { kmh, samples }
    }
  }
  // Respect a deflection: stop at the end of the first consistent stretch.
  for (let n = initial.length; n >= 3; n--) {
    const samples = initial.slice(0, n)
    const kmh = velocity(samples)
    if (kmh && (!measured || n === initial.length || kmh >= measured * 0.9))
      return { kmh: !attack && measured ? measured : kmh, samples }
  }
  if (initial.length > 3) {
    const samples = initial.slice(1)
    const kmh = velocity(samples)
    if (kmh) return { kmh, samples }
  }
  return measured ? { kmh: measured, samples: [] } : null
}

/** A cut to the side camera can hide the hand. Measure a separate stretch in
 * flight, on the way to the receiver, without extrapolating back to launch. */
function serveInFlight(track: readonly Sample[], at: number, nextAt: number): SpeedReading | null {
  const samples = track.filter(p => p[0] >= at && p[0] < Math.min(at + 0.9, nextAt - 0.025))
  for (let i = 0; i + 4 < samples.length; i++) {
    const arc = samples.slice(i, i + 5)
    const first = arc[0]!,
      last = arc[4]!
    if (last[0] - first[0] < 0.06 || Math.abs(last[1] - first[1]) < 1 || arc.some(p => p[3] < 0.5))
      continue
    const kmh = velocity(arc)
    if (kmh && kmh >= 25) return { kmh, samples: arc, inFlight: true }
  }
  return null
}

/** The speed of every serve and attack that can be told, by its key point. */
export function hitReadings(
  replay: CoachRallyReplay | null,
  contacts?: ReplayContactEvent[],
): Map<string, SpeedReading> {
  const speeds = new Map<string, SpeedReading>()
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
    // Only what the film shows can tell a speed.
    const track = (analysis.ball_track ?? []).flatMap(([at, x, y, z, unseen]): Sample[] =>
      unseen ? [] : [[at, x, y, z]],
    )
    const reading =
      launch(event, at, nextAt, track, kind === 'spike') ??
      (kind === 'serve' ? serveInFlight(track, at, nextAt) : null)
    if (reading) speeds.set(event.key_point_id, reading)
    if (reading || kind === 'serve' || (next && replayBallEventKindKey(events, next) === 'block'))
      return
    const stood = event.actors[0]?.court_pos
    if (!stood) return
    const landing = next ? null : ballRoute(replay)?.landing
    const reached = next?.actors[0]?.court_pos
    const end = reached
      ? { ...courtSpot(reached), z: DIG_M, at: nextAt }
      : landing && { x: landing.x, y: landing.y, z: 0.1, at: landing.at }
    const kmh = end && flightKmh(courtSpot(stood), end, end.at - at)
    if (kmh) speeds.set(event.key_point_id, { kmh, samples: [] })
  })
  return speeds
}

export function hitSpeeds(replay: CoachRallyReplay | null, contacts?: ReplayContactEvent[]) {
  return new Map(Array.from(hitReadings(replay, contacts), ([id, reading]) => [id, reading.kmh]))
}
