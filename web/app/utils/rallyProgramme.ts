import type { CoachMatchAnalytics } from '~/lib/coachDomain'
import type { StageAfter } from '~/lib/stageLink'
import { BLOCK_WINDOW_S } from './rallyHighlight'
import type { RallyStory } from './rallyStory'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
export interface ProgrammePerson {
  action: '殺球' | '發球' | '攔網'
  jersey: string | null
  name: string | null
}
export interface ProgrammeStep {
  kind: 'film' | 'close' | 'point' | 'after'
  title: string
  people: ProgrammePerson[]
  seconds: number | null
}
/** Slow footage before the contact, the turn around it, and the way back. */
const CLOSE_S = 5
const POINT_S = 2
const AFTER: Record<StageAfter, string> = {
  match: '回到比賽畫面',
  score: '比分',
  next: '下一球',
  repeat: '重播',
}

/** What the audience will see of a rally, in the order in which it comes. */
export function rallyProgramme(input: {
  story: RallyStory
  hits: readonly Hit[]
  winning: Hit | null
  person: (rosterEntryId: string) => { jersey: string; name: string } | undefined
  first: string
  second: string | null
  after: StageAfter
}): ProgrammeStep[] {
  const { story, hits, winning, first, second } = input
  const who = (hit: Hit, action: ProgrammePerson['action']): ProgrammePerson => {
    const known = hit.roster_entry_id ? input.person(hit.roster_entry_id) : undefined
    return { action, jersey: known?.jersey || null, name: known?.name || null }
  }
  const steps: ProgrammeStep[] = [
    { kind: 'film', title: first, people: [], seconds: story.seconds },
  ]
  if (second && winning) {
    // An attack and the block against it are one replay, whichever of the two won the point.
    const near = (other: Hit, first: Hit) => {
      const later = Number(other.anchor_time_us) - Number(first.anchor_time_us)
      return other.team_id !== first.team_id && later > 0 && later <= BLOCK_WINDOW_S * 1_000_000
    }
    const stopped = winning.action_key === 'block'
    const spike = stopped
      ? hits.findLast(hit => hit.action_key === 'spike' && near(winning, hit))
      : winning
    const block = stopped
      ? winning
      : hits.find(hit => hit.action_key === 'block' && near(hit, winning))
    steps.push({
      kind: 'close',
      title: second,
      people: [
        ...(spike ? [who(spike, spike.action_key === 'serve' ? '發球' : '殺球')] : []),
        ...(block ? [who(block, '攔網')] : []),
      ],
      seconds: CLOSE_S,
    })
    steps.push({ kind: 'point', title: '得分', people: [], seconds: POINT_S })
  }
  steps.push({ kind: 'after', title: AFTER[input.after], people: [], seconds: null })
  return steps
}
