import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { ScoutRow } from './scouting'
import { confirmedPass, scoutRoster } from './scoutDisplay'

const positions = ['first', 'second', 'third', 'fourth'] as const
interface Pass {
  setter: string
  target: string
  count: number
  choices: number
  manual: number
}
type TeamPasses = Record<(typeof positions)[number], Pass | null> & {
  team: string
  total: number
  known: number
  manual: number
}
/** A frozen, bounded picture. Stage sockets accept settings objects, not arrays or free text. */
export interface DistributionScene {
  kind: 'distribution'
  home: TeamPasses | null
  away: TeamPasses | null
}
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

function validTeam(team: unknown): team is TeamPasses | null {
  if (team === null) return true
  if (
    !exact(team, ['team', 'total', 'known', 'manual', ...positions]) ||
    !identifier(team.team) ||
    !count(team.total) ||
    !team.total ||
    !count(team.known) ||
    team.known > team.total ||
    !count(team.manual) ||
    team.manual > team.known
  )
    return false
  const perSetter = new Map<string, { choices: number; shown: number }>()
  const seen = new Set<string>()
  let previous = team.known
  let known = 0
  let manual = 0
  for (const key of positions) {
    const p = team[key]
    if (p === null) {
      previous = 0
      continue
    }
    if (
      !exact(p, ['setter', 'target', 'count', 'manual', 'choices']) ||
      !identifier(p.setter) ||
      !identifier(p.target) ||
      p.setter === p.target ||
      !count(p.count) ||
      p.count < 1 ||
      p.count > previous ||
      !count(p.choices) ||
      p.choices < p.count ||
      p.choices > team.known ||
      !count(p.manual) ||
      p.manual > p.count
    )
      return false
    const pair = p.setter + '/' + p.target
    if (seen.has(pair)) return false
    const totals = perSetter.get(p.setter) ?? { choices: p.choices, shown: 0 }
    totals.shown += p.count
    if (totals.choices !== p.choices || totals.shown > p.choices) return false
    perSetter.set(p.setter, totals)
    seen.add(pair)
    known += p.count
    manual += p.manual
    previous = p.count
  }
  // Counts for pairs outside the four largest must fit both remaining subtotals.
  return (
    [...perSetter.values()].reduce((sum, s) => sum + s.choices, 0) <= team.known &&
    (seen.size === positions.length || known === team.known) &&
    manual <= team.manual &&
    known - manual <= team.known - team.manual
  )
}

export function validDistribution(scene: unknown): scene is DistributionScene {
  return (
    exact(scene, ['kind', 'home', 'away']) &&
    scene.kind === 'distribution' &&
    validTeam(scene.home) &&
    validTeam(scene.away) &&
    !!(scene.home?.known || scene.away?.known) &&
    scene.home?.team !== scene.away?.team
  )
}

export function distributionScene(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  rows: readonly ScoutRow[],
): DistributionScene | null {
  if (!analytics || analytics.match.id !== match.id) return null
  const { players } = scoutRoster(analytics)
  function group(team: string | undefined): TeamPasses | null {
    if (!team) return null
    function belongs(id: string) {
      const player = players.get(id)
      return player?.team_id === team && !!(player?.jersey_number || player?.name?.trim())
    }
    const pairs = new Map<string, Pass>()
    const choices = new Map<string, number>()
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
      const pass = pairs.get(key) ?? { setter, target, count: 0, manual: 0, choices: 0 }
      choices.set(setter, (choices.get(setter) ?? 0) + 1)
      pass.count++
      known++
      if (confirmedPass(row)) {
        pass.manual++
        manual++
      }
      pairs.set(key, pass)
    }
    if (!total) return null
    for (const pair of pairs.values()) pair.choices = choices.get(pair.setter)!
    const [first = null, second = null, third = null, fourth = null] = [...pairs.values()].sort(
      (a, b) => b.count - a.count || b.manual - a.manual,
    )
    return { team, total, known, manual, first, second, third, fourth }
  }
  const scene: DistributionScene = {
    kind: 'distribution',
    home: group(match.teams[0]?.id),
    away: group(match.teams[1]?.id),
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
    const empty = { side, name, stats: null, rows: [] }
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
      rows.push({ setter, target, count: pass.count, choices: pass.choices, manual: pass.manual })
    }
    return { side, name, stats, rows }
  })
}
