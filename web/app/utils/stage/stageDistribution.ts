import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { ScoutRow } from '../scout/scouting'
import { confirmedPass, scoutRoster } from '../scout/scoutDisplay'

const positions = ['first', 'second', 'third', 'fourth', 'fifth'] as const
interface Pass {
  setter: string
  target: string
  count: number
  choices: number
  manual: number
  /** Of these the attack won the point. */
  won: number
  /** Where along the net the ball is hit, 0 at the left hand of the team; null if never seen. */
  along: number | null
}
/** Another setter: how many balls, and the five who get most of them. */
type Target = Pick<Pass, 'target' | 'count'>
const TARGETS = ['a', 'b', 'c', 'd', 'e'] as const
type Other = Record<(typeof TARGETS)[number], Target | null> & { setter: string; count: number }
const OTHERS = ['a', 'b', 'c'] as const
type Others = Record<(typeof OTHERS)[number], Other | null>
export const othersOf = (
  setters: readonly { setter: string; count: number; targets: readonly Target[] }[],
) =>
  Object.fromEntries(
    OTHERS.map((key, index) => {
      const other = setters[index]
      if (!other) return [key, null]
      const targets = TARGETS.map((name, place) => {
        const to = other.targets[place]
        return [name, to ? { target: to.target, count: to.count } : null]
      })
      return [
        key,
        { setter: other.setter, count: other.count, ...Object.fromEntries(targets) } as Other,
      ]
    }),
  ) as Others
type TeamPasses = Record<(typeof positions)[number], Pass | null> & {
  others: Others
  team: string
  total: number
  known: number
  manual: number
}
/**
 * Where the setters send the ball: all of them, or the one who was chosen.
 * A frozen, bounded picture. Stage sockets accept settings objects, not arrays or free text. */
export interface DistributionScene {
  kind: 'distribution'
  home: TeamPasses | null
  away: TeamPasses | null
  pick?: ScoutPick
}
/** What the director chose: one set, and whose sets are shown. Null is all, or whoever sets most. */
export interface ScoutPick {
  set: number | null
  home: string | null
  away: string | null
}
export const EVERYTHING: ScoutPick = { set: null, home: null, away: null }
type Match = Pick<CoachMatchState['match'], 'id' | 'teams'>
const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 9999

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(k => Object.hasOwn(value, k))
  )
}

/** A scene with the keys of its kind, and a choice that is one. */
function shaped(scene: unknown, kind: string): scene is Record<'home' | 'away', unknown> {
  if (!scene || typeof scene !== 'object') return false
  const { pick, ...rest } = scene as Record<string, unknown>
  return (
    exact(rest, ['kind', 'home', 'away']) &&
    rest.kind === kind &&
    (pick === undefined ||
      (exact(pick, ['set', 'home', 'away']) &&
        (pick.set === null || count(pick.set)) &&
        [pick.home, pick.away].every(id => id === null || identifier(id))))
  )
}

function validTeam(team: unknown): team is TeamPasses | null {
  if (team === null) return true
  if (
    !exact(team, ['team', 'total', 'known', 'manual', 'others', ...positions]) ||
    !exact(team.others, OTHERS) ||
    !identifier(team.team) ||
    !count(team.total) ||
    !team.total ||
    !count(team.known) ||
    team.known > team.total ||
    !count(team.manual) ||
    team.manual > team.known
  )
    return false
  let elsewhere = 0
  for (const key of OTHERS) {
    const way = team.others[key]
    if (way === null) continue
    if (
      !exact(way, ['setter', 'count', ...TARGETS]) ||
      !identifier(way.setter) ||
      !count(way.count) ||
      !way.count
    )
      return false
    let given = 0
    for (const name of TARGETS) {
      const to = way[name]
      if (to === null) continue
      if (
        !exact(to, ['target', 'count']) ||
        !identifier(to.target) ||
        to.target === way.setter ||
        !count(to.count) ||
        !to.count
      )
        return false
      given += to.count
    }
    if (given > way.count) return false
    elsewhere += way.count
  }
  const seen = new Set<string>()
  const main = team.first as Pass | null
  let previous = team.known
  let shown = 0
  let manual = 0
  for (const key of positions) {
    const p = team[key]
    if (p === null) {
      previous = 0
      continue
    }
    if (
      !exact(p, ['setter', 'target', 'count', 'manual', 'choices', 'won', 'along']) ||
      !identifier(p.setter) ||
      !identifier(p.target) ||
      p.setter === p.target ||
      !count(p.count) ||
      p.count < 1 ||
      p.count > previous ||
      !count(p.choices) ||
      p.choices < p.count ||
      p.choices > team.known ||
      p.setter !== main?.setter ||
      p.choices !== main.choices ||
      !count(p.manual) ||
      p.manual > p.count ||
      !count(p.won) ||
      p.won > p.count ||
      !(p.along === null || (typeof p.along === 'number' && p.along >= 0 && p.along <= 1))
    )
      return false
    if (seen.has(p.target)) return false
    seen.add(p.target)
    shown += p.count
    manual += p.manual
    previous = p.count
  }
  const choices = main?.choices ?? 0
  return (
    choices + elsewhere <= team.known &&
    // Nothing is left out unless there are more than five to choose from.
    (seen.size === positions.length ? shown <= choices : shown === choices) &&
    manual <= team.manual &&
    shown - manual <= team.known - team.manual
  )
}

export function validDistribution(scene: unknown): scene is DistributionScene {
  return (
    shaped(scene, 'distribution') &&
    validTeam(scene.home) &&
    validTeam(scene.away) &&
    !!(scene.home?.known || scene.away?.known) &&
    scene.home?.team !== scene.away?.team
  )
}

/** Both teams look at the net, so the left hand is on the other side for the one across. */
const alongNet = ({ x, y }: { x: number; y: number }) =>
  Math.min(1, Math.max(0, x < 0.5 ? y : 1 - y))
const middle = (values: readonly number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!

const winningHits = (analytics: CoachMatchAnalytics) =>
  new Set((analytics.action_events ?? []).filter(hit => hit.wins_rally).map(hit => hit.id))
const ofSet = (rows: readonly ScoutRow[], { set }: ScoutPick) =>
  set === null ? rows : rows.filter(row => row.setNumber === set)

/** Who sets in each team, the one who does it most first: what the director can choose from. */
export function settersOf(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  all: readonly ScoutRow[],
  set: number | null,
) {
  const { players } = scoutRoster(analytics?.match.id === match.id ? analytics : null)
  const list = (team: string | undefined) => {
    const sets = new Map<string, number>()
    for (const row of ofSet(all, { ...EVERYTHING, set }))
      if (row.matchId === match.id && row.teamId === team && row.hasSet === true) {
        const setter = actor(row, 'setterId', players)
        if (setter) sets.set(setter, (sets.get(setter) ?? 0) + 1)
      }
    return [...sets]
      .toSorted((a, b) => b[1] - a[1])
      .map(([id, count]) => ({ id, count, label: rosterLabel(players, team!, id)! }))
  }
  return { home: list(match.teams[0]?.id), away: list(match.teams[1]?.id) }
}

export function distributionScene(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  all: readonly ScoutRow[],
  pick = EVERYTHING,
): DistributionScene | null {
  if (!analytics || analytics.match.id !== match.id) return null
  const rows = ofSet(all, pick)
  const winners = winningHits(analytics)
  const { players } = scoutRoster(analytics)
  function group(team: string | undefined, chosen: string | null): TeamPasses | null {
    if (!team) return null
    function belongs(id: string) {
      const player = players.get(id)
      return player?.team_id === team && !!(player?.jersey_number || player?.name?.trim())
    }
    const pairs = new Map<string, Pass>()
    const choices = new Map<string, number>()
    const spots = new Map<Pass, number[]>()
    let total = 0,
      known = 0,
      manual = 0
    for (const row of rows) {
      if (row.matchId !== match.id || row.teamId !== team || row.hasSet !== true) continue
      total++
      const { setterId: setter, targetId: target } = row
      if (
        !identifier(setter) ||
        !identifier(target) ||
        setter === target ||
        !belongs(setter) ||
        !belongs(target) ||
        row.sources.setterId === 'unknown' ||
        row.sources.targetId === 'unknown'
      )
        continue
      const key = setter + '/' + target
      const pass = pairs.get(key) ?? {
        setter,
        target,
        count: 0,
        manual: 0,
        choices: 0,
        won: 0,
        along: null,
      }
      choices.set(setter, (choices.get(setter) ?? 0) + 1)
      pass.count++
      if (row.attackId && winners.has(row.attackId)) pass.won++
      if (row.attackPoint) spots.set(pass, [...(spots.get(pass) ?? []), alongNet(row.attackPoint)])
      known++
      if (confirmedPass(row)) {
        pass.manual++
        manual++
      }
      pairs.set(key, pass)
    }
    if (!total) return null
    for (const pair of pairs.values()) pair.choices = choices.get(pair.setter)!
    for (const [pass, along] of spots) pass.along = middle(along)
    const most = [...choices].toSorted((a, b) => b[1] - a[1])
    const main = most.find(([setter]) => setter === chosen) ?? most[0]
    const passes = [...pairs.values()].sort((a, b) => b.count - a.count || b.manual - a.manual)
    const [first = null, second = null, third = null, fourth = null, fifth = null] = passes.filter(
      pair => pair.setter === main?.[0],
    )
    const others = othersOf(
      most
        .filter(([setter]) => setter !== main?.[0])
        .map(([setter, count]) => ({
          setter,
          count,
          targets: passes.filter(pair => pair.setter === setter),
        })),
    )
    return { team, total, known, manual, others, first, second, third, fourth, fifth }
  }
  const scene: DistributionScene = {
    kind: 'distribution',
    home: group(match.teams[0]?.id, pick.home),
    away: group(match.teams[1]?.id, pick.away),
    pick,
  }
  return validDistribution(scene) ? scene : null
}

/** Resolve display names only against the stage's own roster, including after reconnect. */
export function distributionView(
  scene: DistributionScene,
  match: Match,
  analytics: CoachMatchAnalytics | null,
) {
  const { players } = scoutRoster(analytics?.match.id === match.id ? analytics : null)
  const valid = validDistribution(scene)
  return (['home', 'away'] as const).map((side, i) => {
    const team = match.teams[i]
    const stats = valid ? scene[side] : null
    const name = team?.name || (side === 'home' ? '主隊' : '客隊')
    const empty = { side, name, stats: null, rows: [], others: [], left: 0 }
    if (!stats || stats.team !== team?.id) return empty
    function label(id: string) {
      const p = players.get(id)
      if (!p || p.team_id !== team?.id) return null
      return (
        [p.jersey_number && '#' + p.jersey_number, p.name].filter(Boolean).join(' ').trim() || null
      )
    }
    const rows = []
    for (const pos of positions) {
      const pass = stats[pos]
      if (!pass) continue
      const setter = label(pass.setter),
        target = label(pass.target)
      if (!setter || !target) return empty
      rows.push({
        id: pass.target,
        setterId: pass.setter,
        won: pass.won,
        along: pass.along,
        setter,
        target,
        ratio: pass.count / pass.choices,
        count: pass.count,
        choices: pass.choices,
        manual: pass.manual,
      })
    }
    const others = OTHERS.flatMap(key => {
      const other = stats.others[key]
      const setter = other && label(other.setter)
      if (!other || !setter) return []
      const targets = TARGETS.flatMap(place => {
        const to = other[place]
        const target = to && label(to.target)
        return to && target ? [{ target, count: to.count }] : []
      })
      return [{ id: other.setter, setter, count: other.count, targets }]
    })
    const told = others.reduce((sum, other) => sum + other.count, stats.first?.choices ?? 0)
    return { side, name, stats, rows, others, left: stats.known - told }
  })
}

/** How many are kept of each kind; the picture has no room for more. */
const places = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
] as const
const PLACES = {
  connections: places,
  attackers: places.slice(0, 6),
} as const
type Tally = { count: number; manual: number }
type Connection = Tally & { receiver: string; setter: string; attacker: string }
type Attacker = Tally & {
  attacker: string
  setter: string | null
  setterCount: number | null
  /** Attacks that ended the rally in favour of the attacker. */
  won: number
}
type Ranking<T> = Partial<Record<(typeof places)[number], T | null>> & {
  team: string
  total: number
  known: number
  manual: number
}
/** The first of a list on their places; a stage takes settings objects, no arrays. */
export const placesOf = <T>(kind: keyof typeof PLACES, rows: readonly T[]) =>
  Object.fromEntries(PLACES[kind].map((key, index) => [key, rows[index] ?? null])) as Partial<
    Record<(typeof places)[number], T | null>
  >
type RankedScene<K extends string, T> = {
  kind: K
  home: Ranking<T> | null
  away: Ranking<T> | null
  pick?: ScoutPick
}
export type ConnectionsScene = RankedScene<'connections', Connection>
export type AttackersScene = RankedScene<'attackers', Attacker>

function validRanking(value: unknown, kind: 'connections' | 'attackers') {
  if (value === null) return true
  const podium = PLACES[kind]
  if (
    !exact(value, ['team', 'total', 'known', 'manual', ...podium]) ||
    !identifier(value.team) ||
    !count(value.total) ||
    value.total < 1 ||
    !count(value.known) ||
    value.known > value.total ||
    !count(value.manual) ||
    value.manual > value.known
  )
    return false

  const seen = new Set<string>()
  let previous = value.known
  let manual = 0
  let shown = 0
  for (const key of podium) {
    const row = value[key]
    if (row === null) {
      previous = 0
      continue
    }
    if (
      !exact(row, [
        'attacker',
        'setter',
        'count',
        'manual',
        ...(kind === 'connections' ? ['receiver'] : ['setterCount', 'won']),
      ]) ||
      !identifier(row.attacker) ||
      !count(row.count) ||
      row.count < 1 ||
      row.count > previous ||
      !count(row.manual) ||
      row.manual > row.count ||
      row.setter === row.attacker
    )
      return false
    let id = row.attacker
    if (kind === 'connections') {
      if (!identifier(row.receiver) || !identifier(row.setter) || row.receiver === row.setter)
        return false
      id = [row.receiver, row.setter, row.attacker].join('/')
    } else if (row.setter === null) {
      if (row.setterCount !== null) return false
    } else if (
      !identifier(row.setter) ||
      !count(row.setterCount) ||
      row.setterCount < 1 ||
      row.setterCount > row.count
    ) {
      return false
    }
    if (kind === 'attackers' && (!count(row.won) || row.won > row.count)) return false
    if (seen.has(id)) return false
    seen.add(id)
    shown += row.count
    manual += row.manual
    previous = row.count
  }
  return (
    (seen.size === podium.length || shown === value.known) &&
    manual <= value.manual &&
    shown - manual <= value.known - value.manual
  )
}
function validRankedScene(scene: unknown, kind: 'connections' | 'attackers') {
  if (!shaped(scene, kind) || !validRanking(scene.home, kind) || !validRanking(scene.away, kind))
    return false
  const { home, away } = scene as ConnectionsScene | AttackersScene
  return !!(home?.known || away?.known) && home?.team !== away?.team
}
export function validConnections(scene: unknown): scene is ConnectionsScene {
  return validRankedScene(scene, 'connections')
}
export function validAttackers(scene: unknown): scene is AttackersScene {
  return validRankedScene(scene, 'attackers')
}

type Roster = ReturnType<typeof scoutRoster>['players']
function rosterLabel(players: Roster, team: string, id: string) {
  const p = players.get(id)
  if (p?.team_id !== team) return null
  return [p.jersey_number && '#' + p.jersey_number, p.name].filter(Boolean).join(' ').trim() || null
}
function actor(row: ScoutRow, key: 'receiverId' | 'setterId' | 'attackerId', players: Roster) {
  const id = row[key]
  const source = row.sources[key]
  return (source === 'manual' || source === 'machine') &&
    identifier(id) &&
    row.teamId &&
    rosterLabel(players, row.teamId, id)
    ? id
    : null
}
function rank<T extends Tally>(
  kind: keyof typeof PLACES,
  team: string,
  total: number,
  entries: T[],
): Ranking<T> | null {
  if (!total) return null
  entries.sort((a, b) => b.count - a.count || b.manual - a.manual)
  return {
    team,
    total,
    ...placesOf(kind, entries),
    known: entries.reduce((n, item) => n + item.count, 0),
    manual: entries.reduce((n, item) => n + item.manual, 0),
  }
}

/** Count only complete three-touch sequences. The receiver may also take the third touch. */
export function connectionsScene(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  all: readonly ScoutRow[],
  pick = EVERYTHING,
): ConnectionsScene | null {
  if (analytics?.match.id !== match.id) return null
  const rows = ofSet(all, pick)
  const { players } = scoutRoster(analytics)
  function group(team: string | undefined, chosen: string | null) {
    if (!team) return null
    const tally = new Map<string, Connection>()
    let total = 0
    for (const row of rows) {
      if (
        row.matchId !== match.id ||
        row.teamId !== team ||
        row.hasReception !== true ||
        row.hasSet !== true ||
        row.hasAttack !== true
      )
        continue
      total++
      const receiver = actor(row, 'receiverId', players)
      const setter = actor(row, 'setterId', players)
      if (chosen && setter !== chosen) continue
      const attacker = actor(row, 'attackerId', players)
      if (!receiver || !setter || !attacker || receiver === setter || setter === attacker) continue
      const id = [receiver, setter, attacker].join('/')
      const entry = tally.get(id) ?? { receiver, setter, attacker, count: 0, manual: 0 }
      entry.count++
      if (
        row.sources.receiverId === 'manual' &&
        row.sources.setterId === 'manual' &&
        row.sources.attackerId === 'manual'
      )
        entry.manual++
      tally.set(id, entry)
    }
    return rank('connections', team, total, [...tally.values()])
  }
  const scene: ConnectionsScene = {
    kind: 'connections',
    home: group(match.teams[0]?.id, pick.home),
    away: group(match.teams[1]?.id, pick.away),
    pick,
  }
  return validConnections(scene) ? scene : null
}

/** Direct attacks count even without a set. Never substitute the intended target for the actual hitter. */
export function attackersScene(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  all: readonly ScoutRow[],
  pick = EVERYTHING,
): AttackersScene | null {
  if (analytics?.match.id !== match.id) return null
  const rows = ofSet(all, pick)
  const { players } = scoutRoster(analytics)
  const winners = winningHits(analytics)
  function group(team?: string) {
    if (!team) return null
    const tally = new Map<string, Tally & { won: number; setters: Map<string, number> }>()
    let total = 0
    for (const row of rows) {
      if (
        row.matchId !== match.id ||
        row.teamId !== team ||
        row.hasAttack !== true ||
        row.hasReception === false
      )
        continue
      total++
      const attacker = actor(row, 'attackerId', players)
      if (!attacker) continue
      const entry = tally.get(attacker) ?? {
        count: 0,
        manual: 0,
        won: 0,
        setters: new Map<string, number>(),
      }
      entry.count++
      if (row.attackId && winners.has(row.attackId)) entry.won++
      if (row.sources.attackerId === 'manual') entry.manual++
      const setter = row.hasSet === true ? actor(row, 'setterId', players) : null
      if (setter && setter !== attacker)
        entry.setters.set(setter, (entry.setters.get(setter) ?? 0) + 1)
      tally.set(attacker, entry)
    }
    const hits: Attacker[] = []
    for (const [attacker, { count, manual, won, setters }] of tally) {
      const [best, next] = [...setters].sort((a, b) => b[1] - a[1])
      const top = best && best[1] !== next?.[1] ? best : null
      hits.push({
        attacker,
        count,
        manual,
        won,
        setter: top?.[0] ?? null,
        setterCount: top?.[1] ?? null,
      })
    }
    return rank('attackers', team, total, hits)
  }
  const scene: AttackersScene = {
    kind: 'attackers',
    home: group(match.teams[0]?.id),
    away: group(match.teams[1]?.id),
    pick,
  }
  return validAttackers(scene) ? scene : null
}

function rankingView<T extends Tally, R>(
  scene: RankedScene<string, T> | null,
  match: Match,
  analytics: CoachMatchAnalytics | null,
  /** Null means that a name is missing. */
  resolve: (row: T, label: (id: string) => string | null) => R | null,
) {
  const { players } = scoutRoster(analytics?.match.id === match.id ? analytics : null)
  return (['home', 'away'] as const).map((side, i) => {
    const team = match.teams[i]
    const stats = scene?.[side]
    const name = team?.name || (side === 'home' ? '主隊' : '客隊')
    const empty = { side, name, stats: null, rows: [] }
    if (!stats || stats.team !== team?.id) return empty
    const rows = []
    for (const key of places) {
      const row = stats[key]
      if (!row) continue
      const labels = resolve(row, id => rosterLabel(players, stats.team, id))
      if (!labels) return empty
      rows.push({ ...labels, count: row.count, manual: row.manual, ratio: row.count / stats.known })
    }
    return { side, name, stats, rows }
  })
}

export function connectionsView(
  scene: ConnectionsScene,
  match: Match,
  analytics: CoachMatchAnalytics | null,
) {
  return rankingView(validConnections(scene) ? scene : null, match, analytics, (row, label) => {
    const receiver = label(row.receiver)
    const setter = label(row.setter)
    const attacker = label(row.attacker)
    const ids = [row.receiver, row.setter, row.attacker]
    return receiver && setter && attacker ? { ids, receiver, setter, attacker } : null
  })
}
export function attackersView(
  scene: AttackersScene,
  match: Match,
  analytics: CoachMatchAnalytics | null,
) {
  return rankingView(validAttackers(scene) ? scene : null, match, analytics, (row, label) => {
    const attacker = label(row.attacker)
    const setter = row.setter ? label(row.setter) : null
    if (!attacker || (row.setter && !setter)) return null
    return { id: row.attacker, attacker, setter, setterCount: row.setterCount, won: row.won }
  })
}
