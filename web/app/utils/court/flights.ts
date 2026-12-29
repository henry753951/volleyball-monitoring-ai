import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { courtSpot, HALF_LENGTH, HALF_WIDTH } from '~/lib/court/courtCamera'
import { flightKmh } from '../replay/hitSpeed'
import { eventSpeedKmh } from '../stage/stagePresentation'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
/** As the server sends it: seconds of the clip, metres along, across and above the court. */
export interface RawFlight {
  id: string
  points: [number, number, number, number][]
}
export interface FlightPoint {
  /** Seconds since the hit. */
  at: number
  x: number
  y: number
  z: number
}
export interface Flight {
  id: string
  kind: 'serve' | 'spike'
  hit: Hit
  points: FlightPoint[]
  kmh: number | null
  won: boolean
}
const DOWN_M = 0.3
const DIG_M = 0.7

/** The flights with who hit them and how fast. The way comes in court metres around the net. */
export function matchFlights(analytics: CoachMatchAnalytics, raw: readonly RawFlight[]): Flight[] {
  const known = new Map(raw.map(item => [item.id, item.points]))
  const rallies = new Map<string, Hit[]>()
  for (const hit of analytics.action_events ?? []) {
    const list = rallies.get(hit.rally_id)
    if (list) list.push(hit)
    else rallies.set(hit.rally_id, [hit])
  }
  return [...rallies.values()].flatMap(list => {
    const hits = list.toSorted((a, b) => Number(a.anchor_time_us) - Number(b.anchor_time_us))
    return hits.flatMap((hit, index): Flight[] => {
      const points = known.get(hit.id)
      const kind = hit.action_key
      if (!points?.length || (kind !== 'serve' && kind !== 'spike')) return []
      const from = Number(hit.anchor_time_us) / 1_000_000
      const way = points.map(([at, along, across, z]) => ({
        at: Math.max(0, at - from),
        x: along - HALF_LENGTH,
        y: HALF_WIDTH - across,
        z,
      }))
      return [
        {
          id: hit.id,
          kind,
          hit,
          points: way,
          kmh: kind === 'serve' ? eventSpeedKmh(hit) : attackKmh(hit, hits[index + 1], way, from),
          won: Boolean(hit.wins_rally),
        },
      ]
    })
  })
}
function attackKmh(hit: Hit, next: Hit | undefined, way: readonly FlightPoint[], from: number) {
  // The same figure as in the replay: measured on the film, and only without it from the way.
  const measured = hit.ball_3d?.speed_measured ? eventSpeedKmh(hit) : null
  if (measured) return measured
  if (!hit.route_start || next?.action_key === 'block') return null
  const start = courtSpot(hit.route_start)
  if (next?.route_start)
    return flightKmh(
      start,
      { ...courtSpot(next.route_start), z: DIG_M },
      Number(next.anchor_time_us) / 1_000_000 - from,
    )
  const last = way.at(-1)
  return !next && last && last.z <= DOWN_M ? flightKmh(start, last, last.at) : null
}

/** Each team hits from its own side, whichever end of the hall it had: home from the left. */
export function fromOwnSide(flight: Flight, homeId: string): Flight {
  const home = flight.hit.team_id === homeId
  const start = flight.points[0]!
  if (start.x < 0 === home) return flight
  return { ...flight, points: flight.points.map(point => ({ ...point, x: -point.x, y: -point.y })) }
}
export const fastest = (flights: readonly Flight[], kind: Flight['kind'], count = 5) =>
  flights
    .filter(flight => flight.kind === kind && flight.kmh !== null)
    .toSorted((left, right) => right.kmh! - left.kmh!)
    .slice(0, count)
export function averageKmh(flights: readonly Flight[]) {
  const speeds = flights.flatMap(flight => flight.kmh ?? [])
  return speeds.length
    ? Math.round(speeds.reduce((sum, kmh) => sum + kmh, 0) / speeds.length)
    : null
}

/* All of them after each other: every one flies in its own time, and none waits long. */
const SHOWN_S = 9
const LONGEST_GAP_S = 0.35
const FASTER = 1.25
export const startOf = (index: number, count: number) =>
  index * Math.min(LONGEST_GAP_S, SHOWN_S / Math.max(1, count))
/** How much of a flight is drawn, in its own seconds. */
export const flownAt = (index: number, count: number, clock: number) =>
  (clock - startOf(index, count)) * FASTER
export const showSeconds = (flights: readonly Flight[]) =>
  startOf(Math.max(0, flights.length - 1), flights.length) + 2.2
