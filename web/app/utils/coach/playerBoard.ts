import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { actionDisplayLabel, type CoachPlayerActionEvent } from './coachPlayerActions'

export type MatchHit = NonNullable<CoachMatchAnalytics['action_events']>[number]
type Track = CoachMatchAnalytics['tracks'][number]
type Point = { x: number; y: number }

export interface HitTally {
  total: number
  rallies: number
  counts: Record<string, number>
}

/** Somebody who touched the ball in one rally, as the analysis followed them. */
export interface TrackedPerson {
  key: string
  rallyId: string
  ordinal: number
  /** The side of the court decides: a name written at a hit can be that of somebody else. */
  teamId: string | null
  rosterEntryId: string | null
  hits: MatchHit[]
}

export const EMPTY_TALLY: HitTally = { total: 0, rallies: 0, counts: {} }

/** The order of a rally, which is also the order of the filters. */
const KINDS: ReadonlyArray<readonly [key: string, short: string]> = [
  ['serve', '發'],
  ['serve_receive', '接發'],
  ['spike_receive', '接殺'],
  ['receive', '接'],
  ['set', '舉'],
  ['spike', '殺'],
  ['block', '攔'],
  ['hit', '擊'],
  ['contact', '擊'],
]

export function hitKindOrder(key: string) {
  const index = KINDS.findIndex(([kind]) => kind === key)
  return index < 0 ? KINDS.length : index
}

export function tallyHits(events: readonly MatchHit[]): HitTally {
  const counts: Record<string, number> = {}
  for (const event of events) counts[event.action_key] = (counts[event.action_key] ?? 0) + 1
  return {
    total: events.length,
    rallies: new Set(events.map(event => event.rally_id)).size,
    counts,
  }
}

/** Counted once for the whole list, not once per row. */
export function tallyByPlayer(events: readonly MatchHit[]) {
  const own = new Map<string, MatchHit[]>()
  for (const event of events) {
    if (!event.roster_entry_id) continue
    const list = own.get(event.roster_entry_id)
    if (list) list.push(event)
    else own.set(event.roster_entry_id, [event])
  }
  return new Map([...own].map(([id, list]) => [id, tallyHits(list)]))
}

/** 「發 2 · 殺 5」 */
export function tallyLine(tally: HitTally) {
  return KINDS.filter(([key]) => tally.counts[key])
    .map(([key, short]) => `${short} ${tally.counts[key]}`)
    .join(' · ')
}

export const trackKey = (track: Pick<Track, 'analysis_run_id' | 'track_id'>) =>
  `${track.analysis_run_id}:${track.track_id}`

const hitTrackKey = (event: MatchHit) =>
  event.analysis_run_id !== null && event.track_id !== null
    ? `${event.analysis_run_id}:${event.track_id}`
    : null

export function hitsOfTrack(events: readonly MatchHit[], key: string) {
  return events.filter(event => hitTrackKey(event) === key)
}

/**
 * Only people with a hit: naming them changes the numbers. The others can be named at the
 * annotation desk. Those with a name stay within reach, because a name can be wrong. `everyone`
 * also lists people without such a hit: a wrong hitter is often replaced by one of them.
 */
export function trackedPeople(
  events: readonly MatchHit[],
  tracks: readonly Track[],
  { everyone = false } = {},
) {
  const hitsOf = new Map<string, MatchHit[]>()
  for (const event of events) {
    const key = hitTrackKey(event)
    if (!key) continue
    const list = hitsOf.get(key)
    if (list) list.push(event)
    else hitsOf.set(key, [event])
  }
  const all: TrackedPerson[] = tracks
    .map(track => {
      const hits = (hitsOf.get(trackKey(track)) ?? []).toSorted(byTime)
      return {
        key: trackKey(track),
        rallyId: track.rally_id,
        ordinal: track.rally_ordinal,
        teamId: track.team_id ?? hits.find(hit => hit.team_id)?.team_id ?? null,
        rosterEntryId: track.roster_entry_id,
        hits,
      }
    })
    .filter(person => everyone || person.hits.length)
    .toSorted(
      (left, right) =>
        left.ordinal - right.ordinal ||
        Number(!left.hits.length) - Number(!right.hits.length) ||
        (left.hits.length ? byTime(left.hits[0]!, right.hits[0]!) : 0),
    )
  return {
    named: all.filter(person => person.rosterEntryId),
    unnamed: all.filter(
      person =>
        !person.rosterEntryId && (everyone || person.hits.some(hit => !hit.roster_entry_id)),
    ),
  }
}

export function byRally(people: readonly TrackedPerson[]) {
  const rallies = new Map<string, TrackedPerson[]>()
  for (const person of people) {
    const list = rallies.get(person.rallyId)
    if (list) list.push(person)
    else rallies.set(person.rallyId, [person])
  }
  return [...rallies].map(([rallyId, list]) => ({
    rallyId,
    ordinal: list[0]!.ordinal,
    people: list,
  }))
}

const byTime = (left: MatchHit, right: MatchHit) =>
  Number(BigInt(left.anchor_time_us) - BigInt(right.anchor_time_us))

/** What each hit is called, by id. As in the replay, a receive is named after the ball before it. */
export function hitLabels(events: readonly MatchHit[]) {
  const labels = new Map<string, string>()
  const before = new Map<string, string>()
  for (const event of events.toSorted(byTime)) {
    const key = event.action_key
    const last = before.get(event.rally_id)
    const kind =
      key === 'receive' && last === 'serve'
        ? 'serve_receive'
        : key === 'receive' && last === 'spike'
          ? 'spike_receive'
          : key
    labels.set(event.id, hitKindLabel(kind))
    before.set(event.rally_id, key)
  }
  return labels
}

export const hitKindLabel = (key: string) => (key === 'hit' ? '擊球' : actionDisplayLabel(key))

/** 「舉球 ×2、攔網」 */
export function hitsLine(hits: readonly MatchHit[], labels: ReadonlyMap<string, string>) {
  const counts = new Map<string, number>()
  for (const hit of hits) {
    const label = labels.get(hit.id) ?? hitKindLabel(hit.action_key)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label)).join('、')
}

/** Never "0%" for somebody who did touch the ball. */
export function shareOf(part: number, whole: number) {
  if (!whole) return '–'
  const percent = (part / whole) * 100
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`
}

/** How much of the figures can be trusted; null when every hit has its player. */
export function knownHitsLine(events: readonly MatchHit[]) {
  const known = events.filter(event => event.roster_entry_id).length
  return known < events.length ? `${events.length} 球中，${known} 球知道是誰打的` : null
}

export function toPlayerActionEvent(
  event: MatchHit,
  labels?: ReadonlyMap<string, string>,
): CoachPlayerActionEvent {
  return {
    id: event.id,
    rallyId: event.rally_id,
    setNumber: event.set_number,
    rallyOrdinal: event.rally_ordinal,
    analysisRunId: event.analysis_run_id ?? 'human-ball-event',
    trackId: event.track_id ?? -1,
    anchorTimeUs: event.anchor_time_us,
    contactId: event.contact_id ?? null,
    actionKey: event.action_key,
    actionLabel: labels?.get(event.id) ?? hitKindLabel(event.action_key),
    actionConfidence: event.action_confidence,
    resultKey:
      event.result_key === 'success' || event.result_key === 'failure' ? event.result_key : null,
    routeStart: event.route_start,
    routeEnd: event.route_end,
    courtSide:
      event.court_side === 'left' || event.court_side === 'right' ? event.court_side : null,
    outcome: event.outcome,
  }
}

/**
 * A few positions are computed far outside the hall (a ball seen high above the camera). Such a
 * route is left out; it is never moved to the edge of the court.
 */
export function isNearCourt(point: Point | null): point is Point {
  return point !== null && Math.abs(point.x - 0.5) <= 0.85 && Math.abs(point.y - 0.5) <= 1.2
}

export interface LandingZone {
  column: number
  row: number
  count: number
  /** 0..1, compared with the fullest zone. */
  weight: number
}
export const ZONE_COLUMNS = 6
export const ZONE_ROWS = 3

/** The nine 3 by 3 metre zones of each half. Balls that land outside belong to none. */
export function landingZones(points: readonly Point[]): LandingZone[] {
  const counts = new Map<number, number>()
  for (const { x, y } of points) {
    if (x < 0 || x > 1 || y < 0 || y > 1) continue
    const column = Math.min(ZONE_COLUMNS - 1, Math.floor(x * ZONE_COLUMNS))
    const row = Math.min(ZONE_ROWS - 1, Math.floor(y * ZONE_ROWS))
    const key = row * ZONE_COLUMNS + column
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const most = Math.max(1, ...counts.values())
  return [...counts].map(([key, count]) => ({
    column: key % ZONE_COLUMNS,
    row: Math.floor(key / ZONE_COLUMNS),
    count,
    weight: count / most,
  }))
}
