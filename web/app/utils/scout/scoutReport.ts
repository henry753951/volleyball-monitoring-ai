import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { landingSpot, isIn, zoneCells, type ZoneCell, type ZoneSpot } from '../court/courtZones'
import { hitKindLabel, type MatchHit } from '../coach/playerBoard'
import { isEarned, pointPlays, POINT_WORDS, type PlayKind } from '../replay/pointPlay'
import type { RallyStory } from '../match/rallyStory'
import { storyHead } from '../match/rallyStory'
import type { ScoutRow } from './scouting'

/** Rates are only shown from this many decided hits on (DESIGN.md). */
export const ENOUGH_DECIDED = 3
/** A sentence about somebody needs more than a few balls. */
const WORTH_A_SENTENCE = 5
const MANY_SETS = 10

/** The hit that ended each rally with what it was, by the id of the hit. */
export function rallyEndings(
  match: CoachMatchState['match'] | null,
  analytics: CoachMatchAnalytics | null,
) {
  const endings = new Map<string, PlayKind>()
  if (!match || !analytics || analytics.match.id !== match.id) return endings
  const plays = pointPlays(analytics)
  for (const rally of match.rallies) {
    const { decisive, kind } = plays.resolve(rally)
    if (decisive) endings.set(decisive.id, kind)
  }
  return endings
}
export type Endings = ReadonlyMap<string, PlayKind>

/** What a figure, a tab or a zone stands for: a kind of hit, or how the rally ended. */
export function hitsOf(hits: readonly MatchHit[], key: string, endings: Endings) {
  if (key === 'all') return [...hits]
  if (key === 'points') return hits.filter(hit => isEarned(endings.get(hit.id) ?? 'unknown'))
  if (key === 'errors')
    return hits.filter(hit => {
      const kind = endings.get(hit.id)
      return kind === 'serve_error' || kind === 'spike_error'
    })
  return hits.filter(hit => hit.action_key === key)
}

export interface HitResults {
  total: number
  won: number
  lost: number
  /** Null while too few were decided. */
  rate: number | null
}
export function resultsOf(hits: readonly MatchHit[]): HitResults {
  const won = hits.filter(hit => hit.outcome === 'won').length
  const lost = hits.filter(hit => hit.outcome === 'lost').length
  return {
    total: hits.length,
    won,
    lost,
    rate: won + lost >= ENOUGH_DECIDED ? Math.round((won / (won + lost)) * 100) : null,
  }
}

export interface ReportFigure {
  key: string
  label: string
  value: string
  unit: string
  /** What the figure is made of: a word and how often. */
  parts: { label: string; count: number; tone?: 'good' | 'bad' }[]
  count: number
}
const RATE_LABELS: Record<string, string> = {
  spike: '殺球成功率',
  receive: '接球成功率',
  serve: '發球成功率',
}
const ENDING_WORDS: Partial<Record<PlayKind, string>> = {
  spike: '殺球',
  block: '攔網',
  ace: '發球',
  serve_error: '發球',
  spike_error: '殺球',
}
function endingParts(hits: readonly MatchHit[], endings: Endings) {
  const counts = new Map<string, number>()
  for (const hit of hits) {
    const word = ENDING_WORDS[endings.get(hit.id) ?? 'unknown']
    if (word) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .toSorted((left, right) => right.count - left.count)
}

export function reportFigure(
  hits: readonly MatchHit[],
  key: string,
  endings: Endings,
): ReportFigure {
  const own = hitsOf(hits, key, endings)
  const count = own.length
  if (key === 'points' || key === 'errors')
    return {
      key,
      label: key === 'points' ? '得分' : '失誤丟分',
      value: String(count),
      unit: '分',
      parts: endingParts(own, endings),
      count,
    }
  const { won, lost, rate } = resultsOf(own)
  if (rate === null || !RATE_LABELS[key])
    return {
      key,
      label: key === 'all' ? '全部觸球' : hitKindLabel(key),
      value: String(count),
      unit: '球',
      parts: [],
      count,
    }
  return {
    key,
    label: RATE_LABELS[key],
    value: String(rate),
    unit: '%',
    parts: [
      { label: '成功', count: won, tone: 'good' },
      { label: '失敗', count: lost, tone: 'bad' },
    ],
    count,
  }
}

const MOST_FIGURES = 4
const FEWEST_FIGURES = 3
/** Balls of one kind that make it a part of somebody's game. */
const OFTEN = 5
/** The figures that say most about somebody, always in the same order. */
const weight = (item: { key: string; count: number }) =>
  item.count < OFTEN ? 2 : item.key === 'serve' ? 1 : 0
export function reportFigureKeys(hits: readonly MatchHit[], endings: Endings): string[] {
  const count = (key: string) => hitsOf(hits, key, endings).length
  const points = count('points')
  const errors = count('errors')
  const actions = ['spike', 'receive', 'set', 'serve', 'block']
    .map(key => ({ key, count: count(key) }))
    .filter(item => item.count >= ENOUGH_DECIDED)
  const wanted = [
    ...(points ? ['points'] : []),
    ...(errors ? ['errors'] : []),
    // A serve is everybody's turn; it says less than what somebody is on the court for.
    ...actions.toSorted((left, right) => weight(left) - weight(right) || right.count - left.count),
  ]
    .map(item => (typeof item === 'string' ? item : item.key))
    .slice(0, MOST_FIGURES)
  if (wanted.length < FEWEST_FIGURES) wanted.push('all')
  const order = ['points', 'spike', 'receive', 'set', 'serve', 'block', 'errors', 'all']
  return order.filter(key => wanted.includes(key))
}

export interface ReportLine {
  text: string
  /** The balls that prove it. */
  key: string
}
/** What somebody does well and what costs points, each as one sentence with its own balls. */
export function reportVerdict(
  hits: readonly MatchHit[],
  endings: Endings,
  { best = false, afterSet = null }: { best?: boolean; afterSet?: HitResults | null } = {},
): { good: ReportLine | null; bad: ReportLine | null } {
  const points = hitsOf(hits, 'points', endings)
  const errors = hitsOf(hits, 'errors', endings)
  const spike = resultsOf(hitsOf(hits, 'spike', endings))
  const receive = resultsOf(hitsOf(hits, 'receive', endings))
  const sets = hitsOf(hits, 'set', endings).length
  const decided = (item: HitResults) => item.won + item.lost
  const [way] = endingParts(points, endings)

  /** Whoever sets is judged by what the attackers made of it. */
  const setRate =
    sets >= MANY_SETS && sets > Math.max(spike.total, receive.total) ? afterSet?.rate : null
  const setter = {
    key: 'set',
    text: `舉球後，攻擊成功 ${afterSet?.won} 次，失敗 ${afterSet?.lost} 次`,
  }

  function good(): ReportLine | null {
    if (setRate != null && setRate >= 50) return setter
    if (points.length >= ENOUGH_DECIDED && way) {
      const only = way.count === points.length
      return {
        key: 'points',
        text: best
          ? `拿下 ${points.length} 分，全隊最多`
          : only
            ? `${way.label}拿下 ${way.count} 分`
            : `拿下 ${points.length} 分，${way.count} 分靠${way.label}`,
      }
    }
    if (decided(receive) >= WORTH_A_SENTENCE && receive.rate! >= 60)
      return { key: 'receive', text: `接球成功 ${receive.won} 次，失敗 ${receive.lost} 次` }
    if (decided(spike) >= WORTH_A_SENTENCE && spike.rate! >= 50)
      return { key: 'spike', text: `殺球成功 ${spike.won} 次，失敗 ${spike.lost} 次` }
    if (points.length && way) return { key: 'points', text: `${way.label}拿下 ${way.count} 分` }
    return null
  }
  function bad(): ReportLine | null {
    if (setRate != null && setRate < 40) return setter
    const attack = {
      key: 'spike',
      text: `殺球失敗 ${spike.lost} 次，成功 ${spike.won} 次`,
    }
    if (decided(spike) >= 8 && spike.rate! < 35) return attack
    const [fault] = endingParts(errors, endings)
    const faults = fault && {
      key: 'errors',
      text:
        fault.count === errors.length
          ? `${fault.label}失誤送出 ${errors.length} 分`
          : `失誤送出 ${errors.length} 分`,
    }
    if (faults && errors.length > 1) return faults
    if (decided(receive) >= WORTH_A_SENTENCE && receive.rate! < 55)
      return { key: 'receive', text: `接球失敗 ${receive.lost} 次，成功 ${receive.won} 次` }
    if (decided(spike) >= WORTH_A_SENTENCE && spike.rate! < 40) return attack
    return faults ?? null
  }
  return { good: good(), bad: bad() }
}

/* ---- Where the balls came down ---- */

export const OUTSIDE = 'out'
export function landingSpots(hits: readonly MatchHit[], endings: Endings): ZoneSpot[] {
  return hits.flatMap(hit => {
    const spot = landingSpot(hit.route_end, hit.court_side)
    return spot ? [{ ...spot, id: hit.id, won: isEarned(endings.get(hit.id) ?? 'unknown') }] : []
  })
}
const ZONES = 3
export const zoneKey = (cell: Pick<ZoneCell, 'row' | 'column'>) => `${cell.row}-${cell.column}`
/** The ids of the balls in one of the nine zones, or of those that came down outside. */
export function spotsIn(spots: readonly ZoneSpot[], zone: string) {
  if (zone === OUTSIDE) return new Set(spots.filter(spot => !isIn(spot)).map(spot => spot.id))
  return new Set(
    spots
      .filter(
        spot =>
          isIn(spot) &&
          zoneCells([spot], ZONES).some(cell => cell.count > 0 && zoneKey(cell) === zone),
      )
      .map(spot => spot.id),
  )
}

/* ---- Who plays with whom ---- */

/**
 * `from`: who sets the ball to somebody. `to`: whom somebody sets. `after`: who sets their pass.
 * `meant`: who set it to somebody, but another one hit it.
 */
export type PairRole = 'from' | 'to' | 'after' | 'meant'
const PAIR_FIELDS = {
  from: { own: 'attackerId', other: 'setterId', stage: 'hasAttack', time: 'attackSeconds' },
  to: { own: 'setterId', other: 'targetId', stage: 'hasSet', time: 'setterSeconds' },
  after: { own: 'receiverId', other: 'setterId', stage: 'hasReception', time: 'seconds' },
  meant: { own: 'targetId', other: 'setterId', stage: 'hasSet', time: 'setterSeconds' },
} as const
export const UNKNOWN_PARTNER = '?'
export const NO_SET = '-'
export interface PlayPair {
  /** A roster id, or one of the two above. */
  partner: string
  rows: ScoutRow[]
  won: number
  lost: number
}
export interface PairGroup {
  role: PairRole
  total: number
  /** With a name, the most frequent first. */
  known: PlayPair[]
  /** Balls that nobody can be named for, and balls without a set. */
  rest: PlayPair[]
}

/** The first attack after a reception, seen from one player. */
export function playerPairs(
  rows: readonly ScoutRow[],
  playerId: string,
  outcomeOf: (hitId: string | null) => MatchHit['outcome'] | null,
): PairGroup[] {
  return (['from', 'to', 'after', 'meant'] as const).flatMap(role => {
    const { own, other, stage } = PAIR_FIELDS[role]
    const plays = rows.filter(
      row =>
        row[stage] === true &&
        row[own] === playerId &&
        (role !== 'meant' || row.attackerId !== playerId),
    )
    if (!plays.length) return []
    const index = new Map<string, ScoutRow[]>()
    for (const row of plays) {
      const id = row[other]
      const partner = row.hasSet === false ? NO_SET : id && id !== playerId ? id : UNKNOWN_PARTNER
      const list = index.get(partner)
      if (list) list.push(row)
      else index.set(partner, [row])
    }
    const pairs = [...index]
      .map(([partner, list]) => {
        const results = list.map(row => outcomeOf(row.attackId))
        return {
          partner,
          rows: list,
          won: results.filter(result => result === 'won').length,
          lost: results.filter(result => result === 'lost').length,
        }
      })
      .toSorted((left, right) => right.rows.length - left.rows.length)
    const isRest = (pair: PlayPair) => pair.partner === UNKNOWN_PARTNER || pair.partner === NO_SET
    return [
      {
        role,
        total: plays.length,
        known: pairs.filter(pair => !isRest(pair)),
        rest: pairs.filter(isRest),
      },
    ]
  })
}
export const pairSeconds = (row: ScoutRow, role: PairRole) => row[PAIR_FIELDS[role].time]
export const isPairRole = (value: string): value is PairRole => value in PAIR_FIELDS

/* ---- Film ---- */

/** One line of the film list; it plays from `at` on, and to the end of the rally without `until`. */
export interface FilmBall {
  id: string
  rallyId: string
  setNumber: number
  ordinal: number
  at: number | null
  until: number | null
  /** The key of the hit, for its colour. */
  kind: string | null
  head: string
  fault: boolean
  player: { jersey: string; name: string } | null
  /** The hit itself, when the line is about one. */
  hitId: string | null
}
const HIT_KIND: Partial<Record<PlayKind, string>> = {
  spike: 'spike',
  spike_error: 'spike',
  ace: 'serve',
  serve_error: 'serve',
  block: 'block',
}
/** From hit to hit, not through the whole rally: that is what a coach wants to see of a player. */
export const AFTER_HIT_S = 3.5

export function hitHead(hit: MatchHit, label: string, endings: Endings) {
  const kind = endings.get(hit.id)
  if (kind === 'serve_error') return '發球失誤'
  if (kind === 'spike_error') return '殺球失誤'
  if (kind && isEarned(kind)) return POINT_WORDS[kind]
  return `${label}${hit.outcome === 'won' ? '成功' : hit.outcome === 'lost' ? '失敗' : ''}`
}
export function hitFilm(
  hit: MatchHit,
  label: string,
  endings: Endings,
  player: FilmBall['player'],
): FilmBall {
  const kind = endings.get(hit.id)
  const at = Number(hit.anchor_time_us) / 1_000_000
  return {
    id: hit.id,
    rallyId: hit.rally_id,
    setNumber: hit.set_number,
    ordinal: hit.rally_ordinal,
    at,
    until: kind ? null : at + AFTER_HIT_S,
    kind: hit.action_key,
    head: hitHead(hit, label, endings),
    fault: hit.outcome === 'lost' || kind === 'serve_error' || kind === 'spike_error',
    player,
    hitId: hit.id,
  }
}
/** From the touch of the player to the end of the attack that came out of it. */
export function pairFilm(
  row: ScoutRow,
  role: PairRole,
  attack: MatchHit | null,
  endings: Endings,
  player: FilmBall['player'],
): FilmBall {
  const at = pairSeconds(row, role)
  const ends = attack ? endings.has(attack.id) : false
  const until = row.attackSeconds ?? at
  return {
    id: row.rallyId,
    rallyId: row.rallyId,
    setNumber: row.setNumber,
    ordinal: row.ordinal,
    at,
    until: ends || until === null ? null : until + AFTER_HIT_S,
    kind: attack?.action_key ?? (role === 'after' ? 'receive' : 'set'),
    head: attack ? hitHead(attack, '殺球', endings) : row.hasAttack === false ? '沒有攻擊' : '舉球',
    fault: attack?.outcome === 'lost',
    player,
    hitId: null,
  }
}
export function rallyFilm(story: RallyStory): FilmBall {
  return {
    id: story.rallyId,
    rallyId: story.rallyId,
    setNumber: story.setNumber,
    ordinal: story.ordinal,
    at: null,
    until: null,
    kind: HIT_KIND[story.kind] ?? null,
    head: storyHead(story),
    fault: story.kind === 'serve_error' || story.kind === 'spike_error',
    player: story.player,
    hitId: null,
  }
}
export const byPlay = (left: MatchHit, right: MatchHit) =>
  left.set_number - right.set_number ||
  left.rally_ordinal - right.rally_ordinal ||
  Number(BigInt(left.anchor_time_us) - BigInt(right.anchor_time_us))
