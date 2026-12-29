import { POINT_WORDS, pointPlays, type PlayKind } from '../replay/pointPlay'
import type { CoachMatchAnalytics, CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import { stageTeams } from '../stage/stagePresentation'
import type { Side } from '../stage/stageHighlights'

export type PointKind = PlayKind
export interface RallyStory {
  rallyId: string
  setNumber: number
  ordinal: number
  /** Who got the point; null while that is not known. */
  side: Side | null
  /** Who won the rally right after this one that was not filmed. */
  missed?: Side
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
  /** The step it is in, with about how many seconds are left. */
  work: CoachRally['work']
  /** Capture time of the clip, to place the rally on the time of a live match. */
  startUs: number | null
  endUs: number | null
}

export const LONG_RALLY = 10
const OTHER = { home: 'away', away: 'home' } as const
/** 「Iran 殺球得分」, or 「Algeria 發球失誤」 when the other side gave it away. */
export function storyTitle(story: RallyStory, names: Record<Side, string>) {
  if (!story.side && story.work) return WORK_WORDS[story.work.step]
  if (!story.side) return story.working ? '分析中' : POINT_WORDS.unknown
  const { kind, side } = story
  if (kind === 'serve_error') return `${names[OTHER[side]]} 發球失誤`
  if (kind === 'spike_error') return `${names[OTHER[side]]} 殺球失誤`
  return `${names[side]} ${POINT_WORDS[kind]}`
}
/** How the rally ended, without the teams: their colour says who got the point. */
export const WORK_WORDS = {
  clip: '剪輯中',
  queue: '排隊中',
  analysis: '分析中',
  serve: '等下一球發球',
  winner: '核對誰得分',
  set: '還看不出誰得分',
} as const
/** What the system waits for or does, in the line below. */
const WORK_NOTES: Partial<Record<keyof typeof WORK_WORDS, string>> = {
  serve: '下一球由誰發，就是誰得分',
  winner: '下一球已經開始',
  set: '整局打完再核對',
}
/** Below the head while something is still to come; `left` is how long that takes, in words. */
export function workNote(story: Pick<RallyStory, 'side' | 'work'>, left: string) {
  const step = story.work?.step
  if (!step) return ''
  if (!story.side) return left || WORK_NOTES[step] || ''
  // The next serve may tell the winner before the rally itself was looked at.
  if (step === 'set') return '暫定，整局打完再核對'
  return ['正在看怎麼得分的', left].filter(Boolean).join(' · ')
}
export function storyHead(story: Pick<RallyStory, 'side' | 'working' | 'kind' | 'work'>) {
  if (!story.side && story.work) return WORK_WORDS[story.work.step]
  if (!story.side) return story.working ? '分析中' : POINT_WORDS.unknown
  if (story.kind === 'serve_error') return '發球失誤'
  if (story.kind === 'spike_error') return '殺球失誤'
  return POINT_WORDS[story.kind]
}

/** Every rally in playing order with what a coach wants to read about it. */
export function rallyStories(
  match: CoachMatchState['match'],
  analytics: CoachMatchAnalytics | null,
): RallyStory[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const plays = pointPlays(analytics)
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
      const { hits: own, kind, winning } = plays.resolve(rally)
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
        ...(rally.missed_point_team_id
          ? {
              missed:
                rally.missed_point_team_id === teams.home.id
                  ? ('home' as const)
                  : ('away' as const),
            }
          : {}),
        kind,
        player: (winning?.roster_entry_id && players.get(winning.roster_entry_id)) || null,
        contacts,
        long: contacts >= LONG_RALLY,
        seconds: clip ? Number(clip.duration_us) / 1_000_000 : null,
        playable: clip?.status === 'completed',
        working:
          rally.processing_status !== 'failed' && submission.analysis?.status !== 'completed',
        work: rally.work ?? null,
        startUs: clip ? Number(clip.start_capture_time_us) : null,
        endUs: clip ? Number(clip.end_capture_time_us) : null,
      }
    })
}

export type StoryFilter = 'all' | 'spike' | 'block' | 'ace' | 'error' | 'long'
export const STORY_FILTERS: { value: StoryFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'spike', label: '殺球' },
  { value: 'block', label: '攔網' },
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
