import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { PASS_KINDS, PASS_WORDS, passKind, type PassKind } from '../scout/passQuality'
import type { ScoutRow } from '../scout/scouting'
import { scoutRoster } from '../scout/scoutDisplay'

/** Which balls of a player lie beside them, and whose film runs. */
export interface PlayerBalls {
  /** What they set, or what they attacked. */
  show: 'sets' | 'hits'
  /** Only with this player at the other end of the set. */
  with: string | null
  set: number | null
  /** The one that is played; null is the first. */
  rallyId: string | null
}
const text = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 64
export function validBalls(value: unknown): value is PlayerBalls {
  if (!value || typeof value !== 'object') return false
  const balls = value as Record<string, unknown>
  return (
    (balls.show === 'sets' || balls.show === 'hits') &&
    (balls.with === null || text(balls.with)) &&
    (balls.set === null || Number.isSafeInteger(balls.set)) &&
    (balls.rallyId === null || text(balls.rallyId))
  )
}

export interface StageBall {
  rallyId: string
  setNumber: number
  ordinal: number
  pass: PassKind | null
  /** Who is at the other end of the set. */
  other: { id: string; number: string } | null
  /** The attack itself won the point. */
  won: boolean
  /** Whoever got the point; null while nobody knows. */
  winnerTeamId: string | null
  /** From the serve until it is seen what became of the attack, in seconds of the clip. */
  from: number
  to: number
  /** When the player of the scene touches the ball. */
  at: number
}
export interface BallGroup {
  kind: PassKind | null
  label: string
  balls: StageBall[]
  /** Who is at the other end, the most frequent one first. */
  others: { id: string; number: string; count: number }[]
}

/** A serve flies about a second; before it the audience sees who serves. */
const BEFORE_PASS_S = 2.4
const BEFORE_SET_S = 3.6
const AFTER_HIT_S = 1.8
const AFTER_SET_S = 2.4

function touchOf(row: ScoutRow, show: PlayerBalls['show']) {
  const at = show === 'sets' ? row.setterSeconds : row.attackSeconds
  if (at === null) return null
  const set = row.setterSeconds ?? at
  return {
    at,
    from: Math.max(0, row.seconds === null ? set - BEFORE_SET_S : row.seconds - BEFORE_PASS_S),
    to: row.attackSeconds === null ? set + AFTER_SET_S : row.attackSeconds + AFTER_HIT_S,
  }
}

/** Every ball of a player in the first attack after a serve, by how the serve was received. */
export function ballsOf(
  rows: readonly ScoutRow[],
  match: Pick<CoachMatchState['match'], 'id'>,
  analytics: CoachMatchAnalytics,
  playerId: string,
  { show, set }: Pick<PlayerBalls, 'show' | 'set'>,
): BallGroup[] {
  const { players } = scoutRoster(analytics)
  const winners = new Set(
    (analytics.action_events ?? []).filter(hit => hit.wins_rally).map(hit => hit.id),
  )
  const balls = rows.flatMap((row): StageBall[] => {
    const own = show === 'sets' ? row.hasSet && row.setterId : row.hasAttack && row.attackerId
    if (row.matchId !== match.id || own !== playerId || (set !== null && row.setNumber !== set))
      return []
    const touch = touchOf(row, show)
    if (!touch) return []
    const id = show === 'sets' ? row.targetId : row.setterId
    const other = id ? players.get(id) : undefined
    return [
      {
        rallyId: row.rallyId,
        setNumber: row.setNumber,
        ordinal: row.ordinal,
        pass: passKind(row),
        other: id && other ? { id, number: other.jersey_number || '?' } : null,
        won: Boolean(row.attackId && winners.has(row.attackId)),
        winnerTeamId: row.winnerTeamId,
        ...touch,
      },
    ]
  })
  return [...PASS_KINDS, null].flatMap(kind => {
    const own = balls.filter(ball => ball.pass === kind)
    if (!own.length) return []
    const counts = new Map<string, BallGroup['others'][number]>()
    for (const { other } of own)
      if (other) counts.set(other.id, { ...other, count: (counts.get(other.id)?.count ?? 0) + 1 })
    const others = [...counts.values()].toSorted((a, b) => b.count - a.count)
    // Those for one player lie together, so that it is seen at once who gets most.
    const place = (ball: StageBall) => {
      const index = others.findIndex(item => item.id === ball.other?.id)
      return index < 0 ? others.length : index
    }
    return [
      {
        kind,
        label: kind ? PASS_WORDS[kind] : '其他',
        others,
        balls: own.toSorted((a, b) => place(a) - place(b)),
      },
    ]
  })
}

/** The ball whose film runs: the one that was asked for, or the first that fits, a point before others. */
export function ballOnFilm(groups: readonly BallGroup[], pick: PlayerBalls): StageBall | null {
  const all = groups.flatMap(group => group.balls)
  const fits = all.filter(ball => !pick.with || ball.other?.id === pick.with)
  return (
    all.find(ball => ball.rallyId === pick.rallyId) ??
    fits.find(ball => ball.won) ??
    fits[0] ??
    all[0] ??
    null
  )
}
