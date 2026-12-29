import { isEarned, pointPlays, type PlayKind } from '../replay/pointPlay'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import type { StageReelKind } from '~/lib/stage/stageLink'
import { DEFAULT_REEL_RULES, reelScore, type ReelRules } from '../director/reelRules'
import { eventSpeedKmh, playableRallies, stageTeams } from './stagePresentation'

type Match = CoachMatchState['match']
type ActionEvent = NonNullable<CoachMatchAnalytics['action_events']>[number]
export type Side = 'home' | 'away'

export interface StageMoment {
  rallyId: string
  kind: Exclude<PlayKind, 'point' | 'unknown'> | 'long'
  setNumber: number
  ordinal: number
  /** The hit that decides the moment, in seconds from the start of the clip. */
  at: number
  from: number
  to: number
  contacts: number
  side: Side
  points: Record<Side, number>
  player: { id: string; jersey: string; name: string } | null
  /** The figure in the picture that made the hit. */
  trackId: number | null
  /** The other team touched it, but could not keep it in play. */
  touched: boolean
  /** How fast the deciding serve or attack was. */
  kmh?: number | null
  /** The same scoring attack can also be watched from the serve that started the move. */
  sideOut?: { from: number; receiverId: string | null }
}
export interface StagePoint {
  rallyId: string
  ordinal: number
  winner: Side | null
  /** The score after this rally. */
  home: number
  away: number
  contacts: number
}
export interface StageSheet {
  setNumber: number
  points: StagePoint[]
}
export interface StageLeader {
  id: string
  jersey: string
  name: string
  spikes: number
  blocks: number
  aces: number
  points: number
}

export const REEL_LABELS: Record<StageReelKind, string> = {
  best: '精彩回顧',
  spikes: '殺球得分',
  blocks: '攔網得分',
  aces: '發球得分',
  sideout: '接發一攻',
  faults: '失誤',
  long: '長回合',
}
export const MOMENT_LABELS: Record<StageMoment['kind'], string> = {
  spike: '殺球得分',
  ace: '發球得分',
  block: '攔網得分',
  serve_error: '發球失誤',
  spike_error: '殺球失誤',
  long: '長回合',
}

const LONG_RALLY_CONTACTS = 10
const REEL_LENGTH: Record<StageReelKind, number> = {
  best: 8,
  spikes: 10,
  blocks: 10,
  aces: 10,
  sideout: 10,
  faults: 10,
  long: 5,
}
const LATE_IN_SET = 20
/** An attack is told from the first touch of the side that scored, but not longer than this. */
const BUILD_UP_S = 5
const BEFORE_TOUCH_S = 0.5
const LEAD_S = 2.4
const TAIL_S = 2.2
/** Nobody is proud of an error: the hit, where the ball went, and who got the point. */
const ERROR_LEAD_S = 1
const ERROR_TAIL_S = 1.3
const LONG_LEAD_S = 11

/** What the point was worth in the set. */
export type Stake = 'set' | 'level' | 'lead' | null
export function stakeOf(points: Record<Side, number>, side: Side, setNumber: number): Stake {
  const own = points[side]
  const other = points[side === 'home' ? 'away' : 'home']
  const target = setNumber === 5 ? 15 : 25
  if (own >= target && own - other >= 2) return 'set'
  // Early in a set the lead changes all the time and means nothing.
  if (Math.max(own, other) < target - 10) return null
  return own === other ? 'level' : own - other === 1 ? 'lead' : null
}

/** Seconds at which the last possession of the scoring side begins. */
function possessionStart(events: readonly ActionEvent[], decisive: ActionEvent) {
  let first = decisive
  for (const event of events.slice(0, events.indexOf(decisive)).reverse()) {
    if (event.team_id !== decisive.team_id) break
    first = event
  }
  return Number(first.anchor_time_us) / 1_000_000
}

/** Only a successful first pass converted on the very first attack. The receiver sets up
 * the point; the scorer and the deciding clock stay with the spike. */
function sideOut(
  hits: readonly ActionEvent[],
  winning: ActionEvent | null,
  winner: string,
  opponent: string,
) {
  const [serve, pass, set, attack] = hits
  if (
    serve?.action_key !== 'serve' ||
    serve.team_id !== opponent ||
    pass?.action_key !== 'receive' ||
    (pass.result_key !== 'success' && pass.outcome !== 'won') ||
    set?.action_key !== 'set' ||
    attack?.action_key !== 'spike' ||
    attack !== winning ||
    [pass, set, attack].some(hit => hit.team_id !== winner) ||
    [serve, pass, set, attack].some(hit => hit.result_key === 'failure' || hit.outcome === 'lost')
  )
    return undefined
  return {
    from: Math.max(0, Number(serve.anchor_time_us) / 1_000_000 - BEFORE_TOUCH_S),
    receiverId: pass.roster_entry_id,
  }
}

function pointsAfter(rally: CoachRally, teamId: string) {
  return rally.submission.left_team_id === teamId ? rally.left_score_after : rally.right_score_after
}

/** The running score of every set, rally by rally, like the sheet at the scorer's table. */
export function stageSheets(match: Match): StageSheet[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const sheets = new Map<number, StagePoint[]>()
  const rallies = match.rallies.toSorted(
    (left, right) =>
      left.display_set_number - right.display_set_number ||
      left.display_ordinal - right.display_ordinal,
  )
  for (const rally of rallies) {
    const points = sheets.get(rally.display_set_number) ?? []
    points.push({
      rallyId: rally.id,
      ordinal: rally.display_ordinal,
      winner:
        rally.scoring_team_id === teams.home.id
          ? 'home'
          : rally.scoring_team_id === teams.away.id
            ? 'away'
            : null,
      home: pointsAfter(rally, teams.home.id),
      away: pointsAfter(rally, teams.away.id),
      contacts: rally.submission.contact_count,
    })
    sheets.set(rally.display_set_number, points)
  }
  return [...sheets].map(([setNumber, points]) => ({ setNumber, points }))
}

export function isLongRally(point: Pick<StagePoint, 'contacts'>) {
  return point.contacts >= LONG_RALLY_CONTACTS
}

/** The attack or serve that won each rally, and the long rallies. The server decides which hit won. */
export function stageMoments(match: Match, analytics: CoachMatchAnalytics): StageMoment[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const players = new Map(analytics.players.map(player => [player.roster_entry_id, player]))
  const plays = pointPlays(analytics)
  const seconds = (event: ActionEvent) => Number(event.anchor_time_us) / 1_000_000
  return playableRallies(match).flatMap(rally => {
    const side: Side | null =
      rally.scoring_team_id === teams.home.id
        ? 'home'
        : rally.scoring_team_id === teams.away.id
          ? 'away'
          : null
    const { hits: events, decisive, winning, kind } = plays.resolve(rally)
    const last = events.at(-1)
    if (!side || !last) return []
    const base = {
      rallyId: rally.id,
      setNumber: rally.display_set_number,
      ordinal: rally.display_ordinal,
      contacts: events.length,
      side,
      points: {
        home: pointsAfter(rally, teams.home.id),
        away: pointsAfter(rally, teams.away.id),
      },
    }
    const moments: StageMoment[] = []
    const duration = Number(rally.submission.clip?.duration_us) / 1_000_000
    const tail = seconds(last) + TAIL_S
    const to = duration > seconds(last) ? Math.min(duration, tail) : tail
    const hitter = winning?.roster_entry_id ? players.get(winning.roster_entry_id) : undefined
    if (decisive && kind !== 'point' && kind !== 'unknown') {
      const at = seconds(decisive)
      const earned = isEarned(kind)
      const touched = events.some(
        event =>
          seconds(event) > at && event.team_id !== null && event.team_id !== decisive.team_id,
      )
      moments.push({
        ...base,
        kind,
        at,
        from: Math.max(
          0,
          earned
            ? Math.min(
                at - LEAD_S,
                Math.max(at - BUILD_UP_S, possessionStart(events, decisive) - BEFORE_TOUCH_S),
              )
            : at - ERROR_LEAD_S,
        ),
        to: earned ? to : Math.min(to, at + ERROR_TAIL_S),
        player: hitter
          ? { id: hitter.roster_entry_id, jersey: hitter.jersey_number, name: hitter.name }
          : null,
        trackId: decisive.track_id ?? null,
        touched,
        kmh: kind === 'spike' || kind === 'ace' ? eventSpeedKmh(decisive) : null,
        sideOut: sideOut(
          events,
          winning,
          teams[side].id,
          teams[side === 'home' ? 'away' : 'home'].id,
        ),
      })
    }
    if (events.length >= LONG_RALLY_CONTACTS) {
      const at = seconds(last)
      moments.push({
        ...base,
        kind: 'long',
        at,
        from: Math.max(0, at - LONG_LEAD_S),
        to,
        player: null,
        trackId: null,
        touched: false,
      })
    }
    return moments
  })
}

/** What the point was worth in the set. */
function worthOf(moment: StageMoment) {
  const { points, side, setNumber } = moment
  const late = Math.max(points.home, points.away) >= LATE_IN_SET
  const close = Math.abs(points.home - points.away) <= 2
  const stake = stakeOf(points, side, setNumber)
  return (stake === 'set' ? 8 : stake ? 3 : 0) + (late ? (close ? 5 : 2) : 0)
}

export interface ReelChoice {
  reel: StageReelKind
  setNumber: number | null
  rosterEntryId: string | null
}

/** Picks the strongest moments of a reel, in the order they happened, and ends on the best one. */
export function stageReel(
  moments: readonly StageMoment[],
  choice: ReelChoice,
  rules: ReelRules = DEFAULT_REEL_RULES,
): StageMoment[] {
  const kinds: Record<StageReelKind, readonly StageMoment['kind'][]> = {
    best: rules.kinds,
    spikes: ['spike'],
    blocks: ['block'],
    aces: ['ace'],
    sideout: ['spike'],
    faults: ['serve_error', 'spike_error'],
    long: ['long'],
  }
  // Use the receiver for this filter without assigning the attacker's point to the receiver.
  const candidates =
    choice.reel === 'sideout'
      ? moments.flatMap(moment =>
          moment.sideOut ? [{ ...moment, from: moment.sideOut.from }] : [],
        )
      : moments
  const score = (moment: StageMoment) => reelScore(moment, rules, worthOf(moment))
  // The best of a match is the best of every set, so a star in the list always means the same.
  const taken = new Map<number, number>()
  let count = 0
  const within = (moment: StageMoment) => {
    if (choice.reel !== 'best' || choice.rosterEntryId) return count++ < REEL_LENGTH[choice.reel]
    const before = taken.get(moment.setNumber) ?? 0
    taken.set(moment.setNumber, before + 1)
    return rules.perSet === null || before < rules.perSet
  }
  const picked = candidates
    .filter(
      moment =>
        kinds[choice.reel].includes(moment.kind) &&
        (choice.setNumber === null || moment.setNumber === choice.setNumber) &&
        (choice.rosterEntryId === null ||
          (choice.reel === 'sideout' ? moment.sideOut?.receiverId : moment.player?.id) ===
            choice.rosterEntryId),
    )
    .toSorted((left, right) => score(right) - score(left))
    .filter(within)
  const inOrder = (own: StageMoment[]) =>
    own.toSorted((left, right) => left.setNumber - right.setNumber || left.ordinal - right.ordinal)
  if (choice.reel === 'faults') return inOrder(picked)
  const [best, ...others] = picked
  return best ? [...inOrder(others), best] : []
}

/** The rallies that made it into the best-of reel. */
export const highlightedRallies = (moments: readonly StageMoment[], rules?: ReelRules) =>
  new Set(
    stageReel(moments, { reel: 'best', setNumber: null, rosterEntryId: null }, rules).map(
      moment => moment.rallyId,
    ),
  )

export function reelSeconds(reel: readonly StageMoment[]) {
  return Math.round(reel.reduce((sum, moment) => sum + moment.to - moment.from, 0))
}

/** Of how many winning hits the player is known. A ranking from half of them would be wrong. */
export function namedPoints(moments: readonly StageMoment[]) {
  const won = moments.filter(moment => moment.kind !== 'long' && isEarned(moment.kind))
  const named = won.filter(moment => moment.player).length
  return { named, total: won.length, enough: won.length > 0 && named / won.length >= 0.8 }
}

/** Points scored by a player's own spike, block or serve. */
export function stageLeaders(
  match: Match,
  analytics: CoachMatchAnalytics,
  moments = stageMoments(match, analytics),
): Record<Side, StageLeader[]> {
  const teams = stageTeams(match)
  if (!teams) return { home: [], away: [] }
  const leaders = analytics.players.map(player => {
    const own = moments.filter(moment => moment.player?.id === player.roster_entry_id)
    const spikes = own.filter(moment => moment.kind === 'spike').length
    const blocks = own.filter(moment => moment.kind === 'block').length
    const aces = own.filter(moment => moment.kind === 'ace').length
    return {
      teamId: player.team_id,
      id: player.roster_entry_id,
      jersey: player.jersey_number,
      name: player.name,
      spikes,
      blocks,
      aces,
      points: spikes + blocks + aces,
    }
  })
  const of = (teamId: string) =>
    leaders
      .filter(leader => leader.teamId === teamId && leader.points > 0)
      .toSorted((left, right) => right.points - left.points || right.spikes - left.spikes)
      .map(({ teamId: _teamId, ...leader }) => leader)
  return { home: of(teams.home.id), away: of(teams.away.id) }
}
