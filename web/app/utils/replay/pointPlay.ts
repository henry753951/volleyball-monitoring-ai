import type { ReplayTouch } from './replayTouches'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
export type PlayKind =
  | 'spike'
  | 'ace'
  | 'block'
  | 'serve_error'
  | 'spike_error'
  | 'own_error'
  | 'point'
  | 'unknown'
/** The hits a team can be proud of. */
const EARNED = new Set<PlayKind>(['spike', 'ace', 'block'])
export const isEarned = (kind: PlayKind) => EARNED.has(kind)
/** What the losers gave away, in the words for them. */
export const FAULT_WORDS = {
  serve_error: '發球失誤',
  spike_error: '殺球失誤',
  own_error: '處理失誤',
} as const
export type FaultKind = keyof typeof FAULT_WORDS
export const FAULTS = Object.keys(FAULT_WORDS) as FaultKind[]
export const isFault = (kind: PlayKind | null | undefined): kind is FaultKind =>
  !!kind && kind in FAULT_WORDS
const seconds = (hit: Hit) => Number(hit.anchor_time_us) / 1_000_000
/** So many touches of the others do not make an attack or a block less of a point. */
const MOST_SAVES = 2
const failed = (hit: Hit) => hit.outcome === 'lost' || hit.result_key === 'failure'
const goesOver = (hit: Hit) => hit.action_key === 'serve' || hit.action_key === 'spike'

interface Ending {
  kind: PlayKind
  decisive: Hit | null
}
/**
 * How a rally ended, once it is known who won it. Two things tell it: who had the ball last, and
 * from which hit of the other side it came to them. So every rally has an ending, and none that the
 * ball did not allow. Against the marks of a person it was right for 108 of 112 points.
 */
export function endingOf(all: readonly Hit[], isWinner: (hit: Hit) => boolean | null): Ending {
  const hits = all.filter(hit => isWinner(hit) !== null)
  const last = hits.at(-1)
  if (!last) return { kind: 'point', decisive: null }
  const won = isWinner(last)!
  const start = hits.findLastIndex(hit => isWinner(hit) !== won) + 1
  const own = hits.slice(start)
  const before = hits[start - 1]
  /** What the others failed to bring back: their points, or the fault of who sent it out. */
  const blamed = (hit: Hit | undefined): Ending =>
    hit?.action_key === 'serve'
      ? { kind: 'serve_error', decisive: hit }
      : hit?.action_key === 'spike'
        ? { kind: 'spike_error', decisive: hit }
        : { kind: 'own_error', decisive: null }

  if (won) {
    if (last.action_key === 'serve') return { kind: 'ace', decisive: last }
    if (last.action_key === 'spike') return { kind: 'spike', decisive: last }
    if (last.action_key === 'block')
      return before
        ? { kind: 'block', decisive: last }
        : { kind: 'spike', decisive: own.findLast(goesOver) ?? null }
    // Off the block and back to the attackers: the attack made the point.
    const attack = hits[start - 2]
    if (before?.action_key === 'block' && attack?.action_key === 'spike' && isWinner(attack))
      return { kind: 'spike', decisive: attack }
    const lands = last.ball_3d?.lands?.x
    const over = lands != null && last.court_side && (last.court_side === 'left') === lands > 0.5
    if (over && last.action_key !== 'receive') return { kind: 'spike', decisive: last }
    return blamed(before)
  }
  const played = own.filter(hit => hit.action_key !== 'block')
  const sent = played.findLastIndex(goesOver)
  // A ball that they sent over and had to touch again themselves never got over the net.
  if (played[sent]?.action_key === 'serve') return blamed(played[sent])
  if (sent >= 0 && played.length - 1 - sent <= MOST_SAVES) return blamed(played[sent])
  if (!before || before.action_key === 'receive') return blamed(undefined)
  if (before.action_key === 'serve')
    return played.length <= 1 || (failed(played[0]!) && played.length <= MOST_SAVES)
      ? { kind: 'ace', decisive: before }
      : blamed(undefined)
  const most = before.action_key === 'spike' || before.action_key === 'block' ? MOST_SAVES : 1
  if (played.length > most) return blamed(undefined)
  return { kind: before.action_key === 'block' ? 'block' : 'spike', decisive: before }
}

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
      winning: isEarned(kind) ? decisive : null,
    })
    const winner = rally.scoring_team_id
    if (!winner) return result('unknown')
    const first = hits[0]
    const isWinner = (hit: Hit) => {
      const team = side(hit)
      return team === winner
        ? true
        : team === rally.submission.left_team_id || team === rally.submission.right_team_id
          ? false
          : null
    }
    // A person, or the server from what a person marked, named the hit that won.
    const named = hits.filter(hit => hit.wins_rally)
    const hit = named.length === 1 ? named[0]! : null
    if (hit && !failed(hit) && isWinner(hit)) {
      if (hit.action_key === 'spike' || hit.action_key === 'block')
        return result(hit.action_key, hit)
      const alone = !hits
        .slice(1)
        .some(h => ['spike', 'set', 'serve', 'block'].includes(h.action_key))
      if (hit === first && hit.action_key === 'serve' && hits.length <= 3 && alone)
        return result('ace', hit)
    }
    const { kind, decisive } = endingOf(hits, isWinner)
    // A person said that this hit failed, so it cannot have won.
    return isEarned(kind) && decisive && failed(decisive) ? result('point') : result(kind, decisive)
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
    touch.group === (winning.action_key === 'spike' ? 'attack' : winning.action_key) &&
    (winning.track_id == null || touch.trackId == null || touch.trackId === winning.track_id) &&
    Math.abs(touch.seconds - seconds(winning)) < 0.08
}

export const POINT_WORDS: Record<PlayKind, string> = {
  spike: '殺球得分',
  ace: '發球得分',
  block: '攔網得分',
  serve_error: `對手${FAULT_WORDS.serve_error}`,
  spike_error: `對手${FAULT_WORDS.spike_error}`,
  own_error: `對手${FAULT_WORDS.own_error}`,
  point: '得分',
  unknown: '不知道誰得分',
}
/** Lower than this nobody plays the ball: it has come down. */
const DOWN_M = 0.8
const GROUND_M = 0.25
/** Shares of the court. The place of the ball is not exact enough to call a line. */
const CLEARLY_OUT = { x: 0.03, y: 0.06 }
const TOUCHED_S = 0.35

/** What everybody in the hall saw, so nobody wonders why they got the point. */
export function pointWords(play: { kind: PlayKind; hits: readonly Hit[]; decisive?: Hit | null }) {
  const { kind, hits, decisive } = play
  const last = hits.at(-1)
  const at = last?.ball_3d
  // Marked as a touch, but it is the ball on the floor. What it does after that is a bounce.
  const down = last !== decisive && at?.height_m != null && at.height_m < GROUND_M
  const onFloor =
    down || (last !== decisive && !at?.lands && at?.height_m != null && at.height_m < DOWN_M)
  const spot = onFloor ? at?.court : at?.lands
  const out =
    !!spot &&
    (spot.x < -CLEARLY_OUT.x ||
      spot.x > 1 + CLEARLY_OUT.x ||
      spot.y < -CLEARLY_OUT.y ||
      spot.y > 1 + CLEARLY_OUT.y)
  const between = decisive ? hits.slice(hits.indexOf(decisive) + 1, onFloor ? -1 : undefined) : []
  if (kind === 'spike' && decisive) {
    // Only the hands at the net; a ball that was dug and flew out is another story.
    const block =
      between.length < 2 && between.every(hit => seconds(hit) - seconds(decisive) < TOUCHED_S)
    if (block && out) return '打手出界得分'
    if (block && spot && between[0]) return '打穿攔網得分'
    if (decisive.action_key !== 'spike') return '過網得分'
  }
  if (!between.length && out) {
    if (kind === 'spike_error') return '對手殺球出界'
    if (kind === 'serve_error') return '對手發球出界'
  }
  return POINT_WORDS[kind]
}
export interface PointHero {
  kind: PlayKind
  /** What the scorer did, for the plate on the picture. */
  action: string | null
  /** Why the point was given, for the result. */
  words: string
  player: { id: string; jersey: string; name: string } | null
}
const ACTIONS: Partial<Record<PlayKind, string>> = { spike: '殺球', ace: '發球', block: '攔網' }

/** Who made the point and how, in the few words that a picture has room for. */
export function pointHero(
  analytics: CoachMatchAnalytics | null,
  rally?: CoachRally | null,
): PointHero | null {
  if (!rally?.scoring_team_id) return null
  const play = pointPlays(analytics).resolve(rally)
  const { kind, winning } = play
  const own = analytics?.players.find(p => p.roster_entry_id === winning?.roster_entry_id)
  return {
    kind,
    action: ACTIONS[kind] ?? null,
    words: pointWords(play),
    player: own ? { id: own.roster_entry_id, jersey: own.jersey_number, name: own.name } : null,
  }
}

export const POINT_RESULT_MS = 2400
