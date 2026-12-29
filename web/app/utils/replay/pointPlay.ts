import type { ReplayTouch } from './replayTouches'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'
import { BLOCK_WINDOW_S } from './rallyHighlight'

type Hit = NonNullable<CoachMatchAnalytics['action_events']>[number]
export type PlayKind =
  | 'spike'
  | 'ace'
  | 'block'
  | 'serve_error'
  | 'spike_error'
  | 'point'
  | 'unknown'
/** The hits a team can be proud of. Everything else was given away, or nobody can tell. */
const EARNED = new Set<PlayKind>(['spike', 'ace', 'block'])
export const isEarned = (kind: PlayKind) => EARNED.has(kind)
const seconds = (hit: Hit) => Number(hit.anchor_time_us) / 1_000_000
/** What the attackers may still have tried under the block. */
const SAVES = new Set(['receive', 'hit'])
const MOST_SAVES = 2
/** Touches after an attack that still won the point; one more when a person said that it did. */
const MOST_AFTER = 2
const MOST_AFTER_TOLD = 3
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
  /**
   * An attack that a block sent back for good: nobody of the winners had to touch it again, and
   * the attackers did not get another attack out of it. A touch of an unknown team proves nothing.
   */
  function blockPoint(hits: Hit[], winner: string, opponent: (hit: Hit) => unknown) {
    if (hits.some(hit => hit.wins_rally)) return null
    const at = hits.findLastIndex(hit => hit.action_key === 'block' && side(hit) === winner)
    const block = hits[at]
    const attack = hits[at - 1]
    if (!block || !attack || attack.action_key !== 'spike' || !opponent(attack)) return null
    if (failed(block) || seconds(block) - seconds(attack) > BLOCK_WINDOW_S) return null
    const after = hits.slice(at + 1)
    return after.length <= MOST_SAVES &&
      after.every(hit => opponent(hit) && SAVES.has(hit.action_key))
      ? block
      : null
  }
  /**
   * The last attack decides, also when the others still get a hand on it: a ball that is touched and
   * lost was hit well. As soon as they build an attack of their own, it did not.
   */
  function lastAttack(hits: Hit[], opponent: (hit: Hit) => unknown) {
    const at = hits.findLastIndex(hit => hit.action_key === 'spike')
    const attack = hits[at]
    if (!attack || !side(attack)) return null
    const after = hits.slice(at + 1)
    if (opponent(attack)) {
      // Theirs, and judged lost: whoever touched it afterwards only picked it up. With a block in
      // between nobody can tell whose doing it was.
      const blocked = after.some(hit => hit.action_key === 'block')
      return failed(attack) && !blocked && after.length <= MOST_AFTER
        ? { attack, own: false }
        : null
    }
    if (failed(attack)) return null
    const told = attack.result_key === 'success' || attack.outcome === 'won'
    const built = after.some(
      hit =>
        (opponent(hit) && hit.action_key === 'set') ||
        (!opponent(hit) && hit.action_key === 'block'),
    )
    return !built && after.length <= (told ? MOST_AFTER_TOLD : MOST_AFTER)
      ? { attack, own: true }
      : null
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
      if (hit.action_key === 'spike' || hit.action_key === 'block')
        return result(hit.action_key, hit)
      if (
        hit === first &&
        hit.action_key === 'serve' &&
        hits.length <= 3 &&
        !hits.slice(1).some(h => ['spike', 'set', 'serve', 'block'].includes(h.action_key))
      )
        return result('ace', hit)
    }
    // A serve that was touched and lost: nobody got to set it.
    const [serve, pass, ...rest] = hits
    if (
      serve?.action_key === 'serve' &&
      side(serve) === winner &&
      !failed(serve) &&
      pass?.action_key === 'receive' &&
      failed(pass) &&
      rest.length < MOST_AFTER &&
      rest.every(item => SAVES.has(item.action_key))
    )
      return result('ace', serve)
    const block = blockPoint(hits, winner, opponent)
    if (block) return result('block', block)
    const decided = lastAttack(hits, opponent)
    if (decided) return result(decided.own ? 'spike' : 'spike_error', decided.attack)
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
    touch.group === (winning.action_key === 'spike' ? 'attack' : winning.action_key) &&
    (winning.track_id == null || touch.trackId == null || touch.trackId === winning.track_id) &&
    Math.abs(touch.seconds - seconds(winning)) < 0.08
}

export const POINT_WORDS: Record<PlayKind, string> = {
  spike: '殺球得分',
  ace: '發球得分',
  block: '攔網得分',
  serve_error: '對手發球失誤',
  spike_error: '對手殺球失誤',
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
