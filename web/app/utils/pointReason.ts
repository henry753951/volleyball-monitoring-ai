import { POINT_WORDS, pointPlays } from './pointPlay'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { stageTeams } from './stagePresentation'

export interface PointReason {
  /** Why this team got the point, or why nobody can tell. Empty when it came with the match. */
  who: string
  /** What happened at the end of the rally, when that was seen. */
  how: string | null
  /** For one line of a list. */
  short: string
}
/** After a longer pause a rally may be missing in between; MAX_GAP_US of the server. */
const MAX_GAP_US = 150_000_000

/** What each point is based on, in the words of the rules that were used. By rally. */
export function pointReasons(
  match: CoachMatchState['match'],
  analytics: CoachMatchAnalytics | null,
): Map<string, PointReason> {
  const teams = stageTeams(match)
  if (!teams) return new Map()
  const name = (id: string | null | undefined) =>
    id === teams.home.id ? teams.home.name : id === teams.away.id ? teams.away.name : null
  const { rallies: hits, resolve } = pointPlays(analytics)
  const start = (rally: (typeof match.rallies)[number]) =>
    Number(rally.submission.clip?.start_capture_time_us ?? Number.NaN)
  const end = (rally: (typeof match.rallies)[number]) =>
    Number(
      rally.submission.end_capture_time_us ??
        rally.submission.clip?.end_capture_time_us ??
        Number.NaN,
    )
  const rallies = match.rallies
    .filter(rally => !rally.not_played)
    .toSorted(
      (left, right) =>
        left.display_set_number - right.display_set_number ||
        left.display_ordinal - right.display_ordinal,
    )

  /** What the start of the next rally tells about who served it. */
  function nextServe(index: number) {
    const next = rallies[index + 1]
    if (!next) return { text: '最後一球', team: null }
    const newSet = next.display_set_number !== rallies[index]!.display_set_number
    if (newSet) return { text: '本局最後一球', team: null }
    if (next.submission.analysis?.status !== 'completed')
      return { text: '下一球還沒分析完', team: null }
    if (start(next) - end(rallies[index]!) > MAX_GAP_US) return { text: '下一球隔太久', team: null }
    const first = hits.get(next.id)?.[0]
    if (!first) return { text: '下一球沒抓到擊球', team: null }
    const team = name(first.team_id)
    if (!team) return { text: '看不出誰發下一球', team: null }
    return first.action_key === 'serve'
      ? { text: `下一球由 ${team} 發球`, team }
      : { text: `下一球 ${team} 接發`, team: null }
  }
  function ending(rally: (typeof rallies)[number], winner: string | null) {
    const { hits: own, kind, winning } = resolve(rally)
    if (winning) {
      if (kind === 'block') return `${winner ?? ''} 攔網後，對手沒救起來`.trim()
      const what = kind === 'ace' ? '發球' : '殺球'
      const touched = own
        .slice(own.indexOf(winning) + 1)
        .some(hit => hit.team_id && hit.team_id !== rally.scoring_team_id)
      return `${winner ?? ''} ${what}後，${touched ? '對方沒接起來' : '對方沒碰到球'}`.trim()
    }
    if (kind === 'serve_error') return POINT_WORDS.serve_error
    if (kind === 'spike_error') return POINT_WORDS.spike_error
    return null
  }

  return new Map(
    rallies.map((rally, index) => {
      const winner = name(rally.scoring_team_id)
      const how = ending(rally, winner)
      const reason = (who: string, short: string): PointReason => ({ who, how, short })
      if (rally.point_by_hand)
        return [rally.id, winner ? reason('人工指定', '人工指定') : reason('人工指定', '人工指定')]
      const next = nextServe(index)
      if (!winner) {
        if (rally.submission.analysis?.status !== 'completed')
          return [rally.id, reason('還沒分析完', '還沒分析完')]
        return [rally.id, reason(`看不出誰得分：${next.text}`, next.text)]
      }
      switch (rally.scoring_basis) {
        case 'next_serve':
          return [rally.id, reason(next.text, next.text)]
        case 'set_point':
          return [rally.id, reason(`${winner} 局點，打完換邊`, `${winner} 局點，打完換邊`)]
        case 'team_activity':
          return [rally.id, reason(`${winner} 在慶祝`, `${winner} 在慶祝`)]
        default:
          // Came with the imported match: no rule of the system decided it.
          return [rally.id, reason('', how ?? '')]
      }
    }),
  )
}
