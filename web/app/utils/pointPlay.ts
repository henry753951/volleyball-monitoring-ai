import type { ReplayTouch } from './replayTouches'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coachDomain'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
export type PlayKind = 'spike' | 'ace' | 'serve_error' | 'spike_error' | 'point' | 'unknown'
const failed = (hit: Hit) => hit.outcome === 'lost' || hit.result_key === 'failure'

/** A successful serve may just start a rally. An unlabelled landing can follow a fault. */
export function pointPlays(analytics: CoachMatchAnalytics | null) {
  const rosters = new Map(analytics?.players.map(p => [p.roster_entry_id, p.team_id]))
  const rallies = new Map<string, Hit[]>()
  for (const hit of analytics?.action_events ?? []) {
    const hits = rallies.get(hit.rally_id) ?? []
    hits.push(hit)
    rallies.set(hit.rally_id, hits)
  }
  for (const hits of rallies.values())
    hits.sort((a, b) => Number(a.anchor_time_us) - Number(b.anchor_time_us))
  function side(hit: Hit) {
    const roster = hit.roster_entry_id && rosters.get(hit.roster_entry_id)
    if (roster && hit.team_id && roster !== hit.team_id) return null
    return hit.team_id ?? roster
  }
  function resolve(rally: CoachRally) {
    const hits = rallies.get(rally.id) ?? []
    const result = (kind: PlayKind, decisive: Hit | null = null) => ({
      hits,
      kind,
      decisive,
      winning: kind === 'ace' || kind === 'spike' ? decisive : null,
    })
    const winner = rally.scoring_team_id
    if (!winner) return result('unknown')
    const first = hits[0]
    const opponent = (hit: Hit) => {
      const team = side(hit)
      return (
        team &&
        team !== winner &&
        (team === rally.submission.left_team_id || team === rally.submission.right_team_id)
      )
    }
    if (
      first?.action_key === 'serve' &&
      failed(first) &&
      hits.length <= 2 &&
      !hits.slice(1).some(h => h.action_key === 'spike' || h.action_key === 'set' || h.wins_rally)
    ) {
      return opponent(first) ? result('serve_error', first) : result('point')
    }
    const winning = hits.filter(h => h.wins_rally)
    const hit = winning[0]
    if (winning.length === 1 && hit && !failed(hit) && side(hit) === winner) {
      if (hit.action_key === 'spike') return result('spike', hit)
      if (
        hit === first &&
        hit.action_key === 'serve' &&
        hits.length <= 3 &&
        !hits.slice(1).some(h => ['spike', 'set', 'serve', 'block'].includes(h.action_key))
      )
        return result('ace', hit)
    }
    const last = hits.findLast(h => side(h))
    if (last?.action_key === 'spike' && failed(last) && opponent(last))
      return result('spike_error', last)
    return result('point')
  }
  return { resolve, rallies }
}

/** Keep the other touches for the ball flight and block, but never cut to another actor. */
export function pointFocus(
  analytics: CoachMatchAnalytics | null,
  rally?: CoachRally | null,
  playerId?: string | null,
) {
  if (!rally || !analytics) return null
  const { winning } = pointPlays(analytics).resolve(rally)
  if (!winning || (playerId && winning.roster_entry_id !== playerId)) return null
  return (touch: ReplayTouch) =>
    touch.result !== '失敗' &&
    touch.group === (winning.action_key === 'serve' ? 'serve' : 'attack') &&
    (winning.track_id == null || touch.trackId === winning.track_id) &&
    Math.abs(touch.seconds - Number(winning.anchor_time_us) / 1_000_000) < 0.08
}

export const POINT_RESULT_MS = 2200
