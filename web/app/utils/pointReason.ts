import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { stageTeams } from './stagePresentation'

export interface PointReason {
  /** Why this team got the point, or why nobody can tell. */
  who: string
  /** What happened at the end of the rally, when that was seen. */
  how: string | null
  /** For one line of a list. */
  short: string
}
type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]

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
  const hits = new Map<string, Hit[]>()
  for (const hit of analytics?.action_events ?? []) {
    const list = hits.get(hit.rally_id)
    if (list) list.push(hit)
    else hits.set(hit.rally_id, [hit])
  }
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
    if (!next) return { text: '後面沒有下一球可以看', team: null }
    const newSet = next.display_set_number !== rallies[index]!.display_set_number
    if (newSet) return { text: '這是這一局的最後一球，下一局的發球不能算', team: null }
    if (next.submission.analysis?.status !== 'completed')
      return { text: '下一球還沒分析完', team: null }
    if (start(next) - end(rallies[index]!) > MAX_GAP_US)
      return { text: '下一球隔太久，中間可能漏了球', team: null }
    const first = hits.get(next.id)?.[0]
    if (!first) return { text: '下一球沒抓到擊球', team: null }
    const team = name(first.team_id)
    if (!team) return { text: '下一球看不出是哪邊發球', team: null }
    return first.action_key === 'serve'
      ? { text: `下一球由 ${team} 發球`, team }
      : { text: `下一球是 ${team} 接發，發球的是對面`, team: null }
  }
  function ending(rallyId: string, winner: string | null) {
    const own = hits.get(rallyId) ?? []
    const at = own.findIndex(hit => hit.wins_rally)
    if (at >= 0) {
      const what = own[at]!.action_key === 'serve' ? '發球' : '殺球'
      const touched = own.slice(at + 1).some(hit => hit.team_id && hit.team_id !== own[at]!.team_id)
      return `${winner ?? ''} ${what}後，${touched ? '對方碰到但沒接起來' : '對方沒碰到球'}`.trim()
    }
    const last = own.findLast(hit => hit.team_id)
    if (last?.outcome === 'lost' && last.action_key === 'serve') return '對方發球後沒有過去或出界'
    if (last?.outcome === 'lost' && last.action_key === 'spike') return '對方殺球出界或掛網'
    return null
  }

  return new Map(
    rallies.map((rally, index) => {
      const winner = name(rally.scoring_team_id)
      const how = ending(rally.id, winner)
      const reason = (who: string, short: string): PointReason => ({ who, how, short })
      if (rally.point_by_hand)
        return [
          rally.id,
          winner
            ? reason(`人工指定 ${winner} 得分`, '人工指定')
            : reason('人工指定這球沒人得分', '人工指定沒人得分'),
        ]
      const next = nextServe(index)
      if (!winner) {
        if (rally.submission.analysis?.status !== 'completed')
          return [rally.id, reason('這球還沒分析完', '這球還沒分析完')]
        return [rally.id, reason(`看不出誰得分：${next.text}`, next.text)]
      }
      switch (rally.scoring_basis) {
        case 'next_serve':
          return [rally.id, reason(`${next.text}，得分的隊發下一球`, next.text)]
        case 'set_point':
          return [
            rally.id,
            reason(
              `打完這球就換邊，當時只有 ${winner} 再一分就贏這局`,
              `局末，只有 ${winner} 差一分`,
            ),
          ]
        case 'team_activity':
          return [
            rally.id,
            reason(
              `${next.text}，所以改看球員反應：球落地後是 ${winner} 在慶祝`,
              `${winner} 在慶祝（${next.text}）`,
            ),
          ]
        default:
          return [rally.id, reason(`人工標記 ${winner} 得分`, '人工標記')]
      }
    }),
  )
}
