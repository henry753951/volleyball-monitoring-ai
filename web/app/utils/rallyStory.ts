import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { stageTeams } from './stagePresentation'
import type { Side } from './stageHighlights'

/** How a point was made. `point` is a point whose last hit says nothing certain. */
export type PointKind = 'spike' | 'ace' | 'serve_error' | 'spike_error' | 'point' | 'unknown'

export interface RallyStory {
  rallyId: string
  setNumber: number
  ordinal: number
  /** Who got the point; null while that is not known. */
  side: Side | null
  home: number
  away: number
  kind: PointKind
  player: { id: string; jersey: string; name: string } | null
  contacts: number
  long: boolean
  seconds: number | null
  /** The clip is there and can be played. */
  playable: boolean
  /** The analysis is still on its way. */
  working: boolean
  /** Capture time of the clip, to place the rally on the time of a live match. */
  startUs: number | null
  endUs: number | null
}

export const LONG_RALLY = 10
export const POINT_WORDS: Record<PointKind, string> = {
  spike: '殺球得分',
  ace: '發球得分',
  serve_error: '對方發球失誤',
  spike_error: '對方殺球失誤',
  point: '得分',
  unknown: '不知道誰得分',
}
const OTHER = { home: 'away', away: 'home' } as const
/** 「Iran 殺球得分」, or 「Algeria 發球失誤」 when the other side gave it away. */
export function storyTitle(story: RallyStory, names: Record<Side, string>) {
  if (!story.side) return story.working ? '分析中' : POINT_WORDS.unknown
  const { kind, side } = story
  if (kind === 'serve_error') return `${names[OTHER[side]]} 發球失誤`
  if (kind === 'spike_error') return `${names[OTHER[side]]} 殺球失誤`
  return `${names[side]} ${POINT_WORDS[kind]}`
}
/** The scorers made it themselves; otherwise the other side gave it away or nobody can tell. */
export const isEarned = (kind: PointKind) => kind === 'spike' || kind === 'ace'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]

/** Every rally in playing order with what a coach wants to read about it. */
export function rallyStories(
  match: CoachMatchState['match'],
  analytics: CoachMatchAnalytics | null,
): RallyStory[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const hits = new Map<string, Hit[]>()
  for (const hit of analytics?.action_events ?? []) {
    const list = hits.get(hit.rally_id)
    if (list) list.push(hit)
    else hits.set(hit.rally_id, [hit])
  }
  const players = new Map(
    (analytics?.players ?? []).map(player => [
      player.roster_entry_id,
      { id: player.roster_entry_id, jersey: player.jersey_number, name: player.name },
    ]),
  )
  return match.rallies
    .toSorted(
      (left, right) =>
        left.display_set_number - right.display_set_number ||
        left.display_ordinal - right.display_ordinal,
    )
    .map(rally => {
      const { submission } = rally
      const side: Side | null =
        rally.scoring_team_id === teams.home.id
          ? 'home'
          : rally.scoring_team_id === teams.away.id
            ? 'away'
            : null
      const own = hits.get(rally.id) ?? []
      const winning = own.find(hit => hit.wins_rally)
      // A person also marks where the ball landed; that hit belongs to nobody.
      const last = own.findLast(hit => hit.team_id)
      const kind: PointKind = !side
        ? 'unknown'
        : winning
          ? winning.action_key === 'serve'
            ? 'ace'
            : 'spike'
          : last?.outcome === 'lost' && last.action_key === 'serve'
            ? 'serve_error'
            : last?.outcome === 'lost' && last.action_key === 'spike'
              ? 'spike_error'
              : 'point'
      const after = (teamId: string) =>
        submission.left_team_id === teamId ? rally.left_score_after : rally.right_score_after
      const contacts =
        own.length || (submission.analysis?.contact_count ?? submission.contact_count)
      const clip = submission.clip
      return {
        rallyId: rally.id,
        setNumber: rally.display_set_number,
        ordinal: rally.display_ordinal,
        side,
        home: after(teams.home.id),
        away: after(teams.away.id),
        kind,
        player: (winning?.roster_entry_id && players.get(winning.roster_entry_id)) || null,
        contacts,
        long: contacts >= LONG_RALLY,
        seconds: clip ? Number(clip.duration_us) / 1_000_000 : null,
        playable: clip?.status === 'completed',
        working:
          rally.processing_status !== 'failed' && submission.analysis?.status !== 'completed',
        startUs: clip ? Number(clip.start_capture_time_us) : null,
        endUs: clip ? Number(clip.end_capture_time_us) : null,
      }
    })
}

export type StoryFilter = 'all' | 'spike' | 'ace' | 'error' | 'long'
export const STORY_FILTERS: { value: StoryFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'spike', label: '殺球' },
  { value: 'ace', label: '發球' },
  { value: 'error', label: '失誤' },
  { value: 'long', label: '長回合' },
]
export function fitsFilter(story: RallyStory, filter: StoryFilter) {
  if (filter === 'all') return true
  if (filter === 'long') return story.long
  if (filter === 'error') return story.kind === 'serve_error' || story.kind === 'spike_error'
  return story.kind === filter
}

const RUN = 3
/** Points in a row by one side: the length at the last point of the run, for runs worth a word. */
export function pointRuns(stories: readonly RallyStory[]) {
  const runs = new Map<string, number>()
  let length = 0
  stories.forEach((story, index) => {
    length = story.side && stories[index - 1]?.side === story.side ? length + 1 : 1
    if (story.side && length >= RUN && stories[index + 1]?.side !== story.side)
      runs.set(story.rallyId, length)
  })
  return runs
}

export interface SetLead {
  /** After each point: above nothing the first team leads, below it the second. */
  steps: { rallyId: string; lead: number }[]
  /** The largest lead of a side, at the point where it was reached first. */
  most: { home: { at: number; by: number } | null; away: { at: number; by: number } | null }
  /** The longest run of points, if there was one worth a word. */
  run: { side: 'home' | 'away'; from: number; to: number; points: number } | null
  /** The height of the drawing: a close set must not look like a rout. */
  scale: number
}
const LOWEST_SCALE = 5
const WORTH_A_WORD = 4
/** How a set went, as the lead of one team over the other. */
export function setLead(stories: readonly RallyStory[]): SetLead {
  const steps = stories.map(story => ({ rallyId: story.rallyId, lead: story.home - story.away }))
  const best = (sign: 1 | -1) =>
    steps.reduce<{ at: number; by: number } | null>(
      (found, step, at) =>
        step.lead * sign > (found?.by ?? 0) ? { at, by: step.lead * sign } : found,
      null,
    )
  let run: SetLead['run'] = null
  let from = 0
  stories.forEach((story, to) => {
    if (!story.side || stories[to - 1]?.side !== story.side) from = to
    const points = to - from + 1
    if (story.side && points >= WORTH_A_WORD && points > (run?.points ?? 0))
      run = { side: story.side, from, to, points }
  })
  const most = { home: best(1), away: best(-1) }
  return {
    steps,
    most,
    run,
    scale: Math.max(LOWEST_SCALE, most.home?.by ?? 0, most.away?.by ?? 0),
  }
}
