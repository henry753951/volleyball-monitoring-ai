import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { hitLabels, hitKindLabel, type MatchHit } from '../coach/playerBoard'
import { isEarned, type PlayKind } from '../replay/pointPlay'
import { rallyStories, type RallyStory } from '../match/rallyStory'
import { byPlay, hitFilm, rallyEndings, rallyFilm, type FilmBall } from './scoutReport'
import type { Side } from '../stage/stageHighlights'
import { eventSpeedKmh, leadingSide, type StageTeamRow } from '../stage/stagePresentation'

type Match = CoachMatchState['match']

/** The match as if only one set had been played; null is the whole match. */
export function matchOfSet(match: Match, analytics: CoachMatchAnalytics, set: number | null) {
  if (set === null) return { match, analytics }
  const rallies = match.rallies.filter(rally => rally.display_set_number === set)
  const ids = new Set(rallies.map(rally => rally.id))
  return {
    match: { ...match, rallies, sets: match.sets.filter(item => item.set_number === set) },
    analytics: {
      ...analytics,
      action_events: (analytics.action_events ?? []).filter(hit => ids.has(hit.rally_id)),
    },
  }
}

/** What a line of the comparison is called in the address, and when it is an advantage. */
const LINES: Record<string, { key: string; praise?: string }> = {
  總得分: { key: 'total' },
  殺球得分: { key: 'kill', praise: '殺球得分多' },
  攔網得分: { key: 'block', praise: '攔網得分多' },
  發球得分: { key: 'ace', praise: '發球得分多' },
  殺球成功率: { key: 'spike', praise: '殺球成功率高' },
  接球成功率: { key: 'receive', praise: '接球成功率高' },
  發球失誤: { key: 'fault', praise: '發球失誤少' },
  '最快發球（約）': { key: 'fast' },
}
export const lineKey = (row: Pick<StageTeamRow, 'label'>) => LINES[row.label]?.key ?? null
const CLEAR_COUNT = 3
const CLEAR_POINTS = 5
const CLEAR_RATIO = 1.15
const MOST_PRAISE = 2
/** What each team is clearly better at, the clearest first. */
export function teamStrengths(rows: readonly StageTeamRow[]): Record<Side, string[]> {
  const found = rows
    .flatMap(row => {
      const side = leadingSide(row)
      const praise = LINES[row.label]?.praise
      const [low, high] = [Math.min(row.home, row.away), Math.max(row.home, row.away)]
      const ratio = high / Math.max(1, low)
      const gap = high - low
      return side &&
        praise &&
        ratio >= CLEAR_RATIO &&
        gap >= (row.unit === '%' ? CLEAR_POINTS : CLEAR_COUNT)
        ? [{ side, praise, ratio }]
        : []
    })
    .toSorted((left, right) => right.ratio - left.ratio)
  const of = (side: Side) =>
    found
      .filter(item => item.side === side)
      .slice(0, MOST_PRAISE)
      .map(item => item.praise)
  return { home: of('home'), away: of('away') }
}

const FASTEST = 5
/** Where the points of each team came from. */
export const POINT_SOURCES: { key: string; kinds: PlayKind[]; label: string }[] = [
  { key: 'kill', kinds: ['spike'], label: '殺球得分' },
  { key: 'block', kinds: ['block'], label: '攔網得分' },
  { key: 'ace', kinds: ['ace'], label: '發球得分' },
  { key: 'given', kinds: ['serve_error', 'spike_error'], label: '對方失誤' },
  { key: 'open', kinds: ['point', 'unknown'], label: '其他' },
]

/** The balls behind every figure of the page, by the name of the figure and the team. */
export function teamFilms(match: Match, analytics: CoachMatchAnalytics) {
  const stories = rallyStories(match, analytics)
  const endings = rallyEndings(match, analytics)
  const hits = analytics.action_events ?? []
  const labels = hitLabels(hits)
  const roster = new Map(analytics.players.map(player => [player.roster_entry_id, player]))
  const byId = new Map(hits.map(hit => [hit.id, hit]))
  const teamIds = { home: match.teams[0]?.id, away: match.teams[1]?.id }
  const person = (hit: MatchHit) => {
    const player = roster.get(hit.roster_entry_id ?? '')
    return player ? { jersey: player.jersey_number, name: player.name } : null
  }
  const film = (hit: MatchHit) =>
    hitFilm(hit, labels.get(hit.id) ?? hitKindLabel(hit.action_key), endings, person(hit))
  /** The hit that ended a rally: the film starts there and not with the serve. */
  const decisive = new Map(
    [...endings.keys()].flatMap(id => {
      const hit = byId.get(id)
      return hit ? [[hit.rally_id, hit] as const] : []
    }),
  )
  const rally = (story: RallyStory): FilmBall => {
    const hit = decisive.get(story.rallyId)
    return hit ? film(hit) : rallyFilm(story)
  }
  const sideOf = (hit: MatchHit): Side | null => {
    const team = roster.get(hit.roster_entry_id ?? '')?.team_id ?? hit.team_id
    return !team ? null : team === teamIds.home ? 'home' : team === teamIds.away ? 'away' : null
  }
  const hitsOf = (side: Side, key: string) =>
    hits.filter(hit => hit.action_key === key && sideOf(hit) === side).toSorted(byPlay)

  return function balls(key: string, side: Side): { balls: FilmBall[]; start: string | null } {
    const all = (list: FilmBall[], start: string | null = null) => ({ balls: list, start })
    if (key === 'total') return all(stories.filter(story => story.side === side).map(rally))
    const source = POINT_SOURCES.find(item => item.key === key)
    if (source)
      return all(
        stories
          .filter(story => story.side === side && source.kinds.includes(story.kind))
          .map(rally),
      )
    if (key === 'spike' || key === 'receive') return all(hitsOf(side, key).map(film))
    if (key === 'fault')
      return all(
        hitsOf(side, 'serve')
          .filter(hit => hit.outcome === 'lost')
          .map(film),
      )
    if (key === 'fast') {
      const quick = hitsOf(side, 'serve')
        .flatMap(hit => {
          const kmh = eventSpeedKmh(hit)
          return kmh === null ? [] : [{ hit, kmh }]
        })
        .toSorted((left, right) => right.kmh - left.kmh)
        .slice(0, FASTEST)
      return all(
        quick
          .toSorted((left, right) => byPlay(left.hit, right.hit))
          .map(({ hit, kmh }) => ({ ...film(hit), head: `發球 ${kmh} km/h` })),
        quick[0]?.hit.id ?? null,
      )
    }
    return all([])
  }
}
/** Everything one player scored with. */
export function scorerFilm(
  match: Match,
  analytics: CoachMatchAnalytics,
  playerId: string,
): FilmBall[] {
  const endings = rallyEndings(match, analytics)
  return (analytics.action_events ?? [])
    .filter(hit => hit.roster_entry_id === playerId && isEarned(endings.get(hit.id) ?? 'unknown'))
    .toSorted(byPlay)
    .map(hit => hitFilm(hit, hitKindLabel(hit.action_key), endings, null))
}
