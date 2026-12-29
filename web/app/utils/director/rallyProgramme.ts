import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { BLOCK_WINDOW_S } from '../replay/rallyHighlight'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
export interface ProgrammePerson {
  action: '殺球' | '發球' | '攔網'
  jersey: string | null
  name: string | null
}

/** Whom the replay of a point shows. An attack and the block against it are one replay. */
export function programmePeople(
  hits: readonly Hit[],
  winning: Hit | null,
  person: (rosterEntryId: string) => { jersey: string; name: string } | undefined,
): ProgrammePerson[] {
  if (!winning) return []
  const near = (other: Hit, first: Hit) => {
    const later = Number(other.anchor_time_us) - Number(first.anchor_time_us)
    return other.team_id !== first.team_id && later > 0 && later <= BLOCK_WINDOW_S * 1_000_000
  }
  const stopped = winning.action_key === 'block'
  const hit = stopped
    ? hits.findLast(item => item.action_key === 'spike' && near(winning, item))
    : winning
  const block = stopped
    ? winning
    : hits.find(item => item.action_key === 'block' && near(item, winning))
  const who = (item: Hit, action: ProgrammePerson['action']): ProgrammePerson => {
    const known = item.roster_entry_id ? person(item.roster_entry_id) : undefined
    return { action, jersey: known?.jersey || null, name: known?.name || null }
  }
  return [
    ...(hit ? [who(hit, hit.action_key === 'serve' ? '發球' : '殺球')] : []),
    ...(block ? [who(block, '攔網')] : []),
  ]
}
