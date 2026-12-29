import { smallScreen } from '../app/smallScreen'
import { pointPlays } from '../replay/pointPlay'
import { CLIP_EDITION } from '~/lib/media/clipEdition'
import { isLiveCaptureSource } from '~/lib/media/mediaTimeline'
import type {
  CoachMatchAnalytics,
  CoachMatchState,
  CoachRally,
  CoachSet,
  CoachTeam,
} from '~/lib/coach/coachDomain'
import type { Match as CoreMatch } from '~/lib/app/coreDomain'

type Match = CoachMatchState['match']
type ListedMatch = {
  readonly teams: readonly CoachTeam[]
  readonly sets: readonly (Omit<CoreMatch['sets'][number], 'sideAssignments'> & {
    readonly sideAssignments: readonly CoreMatch['sets'][number]['sideAssignments'][number][]
  })[]
}
type ActionEvent = NonNullable<CoachMatchAnalytics['action_events']>[number]
type Point = { x: number; y: number }

export interface StageSide {
  team: CoachTeam
  points: number
  sets: number
}
export interface StageScore {
  setNumber: number
  home: StageSide
  away: StageSide
}
export interface StageSetResult {
  number: number
  home: number
  away: number
  winner: 'home' | 'away' | null
}
export interface StageRoute {
  start: Point
  end: Point
  won: boolean
}
export interface StagePlayerCard {
  id: string
  teamId: string
  jersey: string
  name: string
  position: string
  total: number
  serves: number
  spikes: number
  receives: number
  sets: number
  blocks: number
  spikeRate: number | null
  serveRate: number | null
  topServeKmh: number | null
  routes: StageRoute[]
  highlight: { rallyId: string; atSeconds: number; along: number } | null
}
export interface StageTeamRow {
  label: string
  home: number
  away: number
  unit?: string
  /** Errors: the lower figure is the better one. */
  fewerIsBetter?: boolean
}
export function leadingSide(row: StageTeamRow): 'home' | 'away' | null {
  if (row.home === row.away) return null
  return row.home > row.away !== Boolean(row.fewerIsBetter) ? 'home' : 'away'
}

/** How full a bar is, 0 to 1: a percentage is a share of 100, a count is compared with the other team. */
export function rowShare(row: StageTeamRow, side: 'home' | 'away') {
  return row[side] / (row.unit === '%' ? 100 : Math.max(row.home, row.away, 1))
}

/** Balls faster than this are measuring errors, not volleyball. */
const FASTEST_KMH = 130
const REGULAR_SET_POINTS = 25
const DECIDING_SET_POINTS = 15
const DECIDING_SET = 5

type SetFacts = Pick<
  CoachSet,
  'set_number' | 'status' | 'left_score' | 'right_score' | 'winning_team_id' | 'side_assignment'
>
type MatchFacts = { teams: readonly CoachTeam[]; sets: readonly SetFacts[] }

export function stageTeams(
  match: Pick<MatchFacts, 'teams'>,
): { home: CoachTeam; away: CoachTeam } | null {
  const [home, away] = match.teams
  return home && away ? { home, away } : null
}

/** The match list has the same facts under other names. */
export function listedMatchSets(match: ListedMatch): StageSetResult[] {
  return stageSets({
    teams: match.teams,
    sets: match.sets.map(set => {
      const side = set.sideAssignments.at(-1)
      return {
        set_number: set.setNumber,
        status: set.status,
        left_score: set.leftScore,
        right_score: set.rightScore,
        winning_team_id: set.winningTeamId ?? null,
        side_assignment: side
          ? { id: side.id, left_team_id: side.leftTeamId, right_team_id: side.rightTeamId }
          : null,
      }
    }),
  })
}

function setPoints(set: SetFacts, teamId: string) {
  return set.side_assignment?.right_team_id === teamId ? set.right_score : set.left_score
}

/** Sets are often left "live" after the last point, so the score decides who won. */
export function stageSets(match: MatchFacts): StageSetResult[] {
  const teams = stageTeams(match)
  if (!teams) return []
  return match.sets.map(set => {
    const home = setPoints(set, teams.home.id)
    const away = setPoints(set, teams.away.id)
    const target = set.set_number >= DECIDING_SET ? DECIDING_SET_POINTS : REGULAR_SET_POINTS
    const over = Math.max(home, away) >= target && Math.abs(home - away) >= 2
    const ended = over || Boolean(set.winning_team_id) || set.status.toLowerCase() === 'finished'
    return {
      number: set.set_number,
      home,
      away,
      winner: ended && home !== away ? (home > away ? 'home' : 'away') : null,
    }
  })
}

/** The source that is on air now. An imported file is also "live" while it is processed. */
export function liveCaptureId(match: Match): string | null {
  return (
    match.captures.find(
      capture =>
        capture.status.toLowerCase() === 'live' && isLiveCaptureSource(capture.source_kind),
    )?.id ?? null
  )
}

export function playableRallies(match: Match): CoachRally[] {
  return match.rallies
    .filter(rally => rally.submission.clip?.status === 'completed')
    .toSorted(
      (left, right) =>
        left.display_set_number - right.display_set_number ||
        left.display_ordinal - right.display_ordinal,
    )
}

export function rallyClipUrl(rally: CoachRally): string | null {
  const clip = rally.submission.clip
  return clip
    ? `/api/v1/analysis/rallies/${rally.id}/clip?clipJobId=${encodeURIComponent(clip.id)}&r=${CLIP_EDITION}${smallScreen() ? '&size=small' : ''}`
    : null
}

/** Changes when a rally is cut again or its analysis is ready: what was read before is old then. */
export function rallyEdition(rally: CoachRally | null | undefined): string {
  const { clip, analysis } = rally?.submission ?? {}
  return `${clip?.status === 'completed' ? clip.id : ''}:${analysis?.status === 'completed' ? analysis.id : ''}`
}

function rallyPoints(rally: CoachRally, teamId: string) {
  return rally.submission.left_team_id === teamId ? rally.left_score_after : rally.right_score_after
}

/** The score while a rally is played; `after` shows it with the point it decided. */
export function stageScore(
  match: Match,
  rally: CoachRally | null,
  after = true,
): StageScore | null {
  const teams = stageTeams(match)
  if (!teams) return null
  const results = stageSets(match)
  const current = results.at(-1)
  const setNumber = rally?.display_set_number ?? current?.number ?? 1
  const won = (side: 'home' | 'away') =>
    results.filter(set => set.winner === side && (rally ? set.number < setNumber : true)).length
  // The rally before it may have no clip, or be a point that nobody recorded.
  const own = (id: string) => (rally && !after && rally.scoring_team_id === id ? 1 : 0)
  const points = (side: 'home' | 'away') => {
    const { id } = teams[side]
    return rally ? Math.max(0, rallyPoints(rally, id) - own(id)) : (current?.[side] ?? 0)
  }
  return {
    setNumber,
    home: { team: teams.home, points: points('home'), sets: won('home') },
    away: { team: teams.away, points: points('away'), sets: won('away') },
  }
}

function onCourt(point: Point | null): point is Point {
  return point !== null && point.x > -0.35 && point.x < 1.35 && point.y > -0.5 && point.y < 1.5
}

function rate(events: readonly ActionEvent[]) {
  const known = events.filter(event => event.outcome !== 'unknown')
  return known.length ? known.filter(event => event.outcome === 'won').length / known.length : null
}

export function eventSpeedKmh(event: Pick<ActionEvent, 'ball_3d'>): number | null {
  const speed = event.ball_3d?.speed_mps
  if (speed === null || speed === undefined) return null
  const kmh = speed * 3.6
  return kmh > 0 && kmh <= FASTEST_KMH ? Math.round(kmh) : null
}

function topSpeed(events: readonly ActionEvent[]) {
  const speeds = events.map(eventSpeedKmh).filter(speed => speed !== null)
  return speeds.length ? Math.max(...speeds) : null
}

export function stagePlayer(
  analytics: CoachMatchAnalytics,
  rosterEntryId: string,
  match?: Match,
): StagePlayerCard | null {
  const player = analytics.players.find(item => item.roster_entry_id === rosterEntryId)
  if (!player) return null
  const events = (analytics.action_events ?? []).filter(
    event => event.roster_entry_id === rosterEntryId,
  )
  const of = (key: string) => events.filter(event => event.action_key === key)
  const spikes = of('spike')
  const serves = of('serve')
  const plays = match && pointPlays(analytics)
  const won =
    match && plays
      ? playableRallies(match).flatMap(rally => {
          const { winning } = plays.resolve(rally)
          return winning?.roster_entry_id === rosterEntryId ? [winning] : []
        })
      : []
  const best = won.findLast(event => event.action_key === 'spike') ?? won.at(-1)
  return {
    id: player.roster_entry_id,
    teamId: player.team_id,
    jersey: player.jersey_number,
    name: player.name,
    position: player.position,
    total: events.length,
    serves: serves.length,
    spikes: spikes.length,
    receives: of('receive').length,
    sets: of('set').length,
    blocks: of('block').length,
    spikeRate: rate(spikes),
    serveRate: rate(serves),
    topServeKmh: topSpeed(serves),
    routes: (spikes.length ? spikes : serves).flatMap(event =>
      onCourt(event.route_start) && onCourt(event.route_end)
        ? [{ start: event.route_start, end: event.route_end, won: event.outcome === 'won' }]
        : [],
    ),
    highlight: best
      ? {
          rallyId: best.rally_id,
          atSeconds: Number(best.anchor_time_us) / 1_000_000,
          along: onCourt(best.route_start) ? best.route_start.x : 0.5,
        }
      : null,
  }
}

function pointCounts(match: Match, analytics: CoachMatchAnalytics) {
  const { resolve } = pointPlays(analytics)
  const won = match.rallies.map(rally => ({
    team: rally.scoring_team_id,
    hit: resolve(rally).winning,
  }))
  return (id: string, key: string) =>
    won.filter(p => p.team === id && p.hit?.action_key === key).length
}

/** Of the rallies in which the other team served, how many were won. Whoever wins a point serves next. */
function sideOut(match: Match, teams: NonNullable<ReturnType<typeof stageTeams>>) {
  const received = { home: 0, away: 0 }
  const won = { home: 0, away: 0 }
  const rallies = match.rallies.toSorted(
    (left, right) =>
      left.display_set_number - right.display_set_number ||
      left.display_ordinal - right.display_ordinal,
  )
  const sideOf = (rally?: Match['rallies'][number]) =>
    rally?.scoring_team_id
      ? rally.scoring_team_id === teams.home.id
        ? ('home' as const)
        : ('away' as const)
      : null
  rallies.forEach((rally, index) => {
    const before = rallies[index - 1]
    const winner = sideOf(rally)
    const server =
      before?.display_set_number === rally.display_set_number && !before.missed_point_team_id
        ? sideOf(before)
        : null
    if (!winner || !server) return
    const receiver = server === 'home' ? 'away' : 'home'
    received[receiver] += 1
    if (winner === receiver) won[receiver] += 1
  })
  const share = (side: Side) =>
    received[side] ? Math.round((100 * won[side]) / received[side]) : 0
  return { home: share('home'), away: share('away') }
}

/**
 * What an audience may read: only figures that come from the score, or from the hit that ended a
 * rally. Rates and speeds are estimates and stay with the coach.
 */
export function audienceRows(match: Match, analytics: CoachMatchAnalytics): StageTeamRow[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const total = { home: 0, away: 0 }
  const run = { home: 0, away: 0 }
  for (const set of stageSets(match)) {
    total.home += set.home
    total.away += set.away
    const won = match.rallies
      .filter(rally => rally.display_set_number === set.number && rally.scoring_team_id)
      .toSorted((left, right) => left.display_ordinal - right.display_ordinal)
      .map(rally => (rally.scoring_team_id === teams.home.id ? 'home' : 'away'))
    let length = 0
    won.forEach((side, index) => {
      length = won[index - 1] === side ? length + 1 : 1
      run[side] = Math.max(run[side], length)
    })
  }
  const wonBy = pointCounts(match, analytics)
  const byHit = (key: string) => ({
    home: wonBy(teams.home.id, key),
    away: wonBy(teams.away.id, key),
  })
  const hits = [
    { label: '殺球得分', ...byHit('spike') },
    { label: '攔網得分', ...byHit('block') },
    { label: '發球得分', ...byHit('serve') },
  ]
  // Every point is in one of these lines, so they add up to the first.
  const given = (side: Side) =>
    Math.max(0, total[side] - hits.reduce((sum, item) => sum + item[side], 0))
  return [
    { label: '總得分', ...total },
    ...hits,
    { label: '對手失誤與其他', home: given('home'), away: given('away') },
    { label: '接發球得分率', ...sideOut(match, teams), unit: '%' },
    { label: '最多連續得分', ...run },
  ].filter(item => item.home > 0 || item.away > 0)
}

export function stageTeamRows(match: Match, analytics: CoachMatchAnalytics): StageTeamRow[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const wonBy = pointCounts(match, analytics)
  const teamOf = new Map(analytics.players.map(player => [player.roster_entry_id, player.team_id]))
  const events = analytics.action_events ?? []
  const of = (teamId: string, key: string) =>
    events.filter(
      event =>
        event.action_key === key &&
        ((event.roster_entry_id && teamOf.get(event.roster_entry_id)) ?? event.team_id) === teamId,
    )
  const row = (
    label: string,
    value: (teamId: string) => number | null,
    unit?: string,
  ): StageTeamRow => ({
    label,
    home: value(teams.home.id) ?? 0,
    away: value(teams.away.id) ?? 0,
    ...(unit ? { unit } : {}),
  })
  const percent = (value: number | null) => (value === null ? null : Math.round(value * 100))
  return [
    row('總得分', id =>
      stageSets(match).reduce((sum, set) => sum + set[id === teams.home.id ? 'home' : 'away'], 0),
    ),
    row('殺球得分', id => wonBy(id, 'spike')),
    row('攔網得分', id => wonBy(id, 'block')),
    row('發球得分', id => wonBy(id, 'serve')),
    row('殺球成功率', id => percent(rate(of(id, 'spike'))), '%'),
    row('接球成功率', id => percent(rate(of(id, 'receive'))), '%'),
    {
      ...row('發球失誤', id => of(id, 'serve').filter(event => event.outcome === 'lost').length),
      fewerIsBetter: true,
    },
    row('最快發球（約）', id => topSpeed(of(id, 'serve')), 'km/h'),
  ].filter(item => item.home > 0 || item.away > 0)
}

/** The rally played last; the list comes in the order in which rallies were added. */
export function newestRally(match: Match) {
  return match.rallies.reduce<CoachRally | null>(
    (last, rally) =>
      !last ||
      rally.display_set_number > last.display_set_number ||
      (rally.display_set_number === last.display_set_number &&
        rally.display_ordinal > last.display_ordinal)
        ? rally
        : last,
    null,
  )
}

/** Which team stands on which side of the picture in this rally. */
export function sidesOf(match: Match, rally: CoachRally | null | undefined) {
  const [home, away] = match.teams
  if (!rally || !home || !away) return null
  const one = { side: 'home', name: home.name } as const
  const two = { side: 'away', name: away.name } as const
  return rally.submission.left_team_id === away.id
    ? { left: two, right: one }
    : { left: one, right: two }
}
