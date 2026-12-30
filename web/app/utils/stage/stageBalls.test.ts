import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { parseStageScene } from '~/lib/stage/stageLink'
import { scoutingRows, type ScoutRow } from '../scout/scouting'
import { ballOnFilm, ballsOf } from './stageBalls'

const analytics = {
  match: { id: 'm' },
  players: ['s', 'a', 'b'].map((id, index) => ({
    roster_entry_id: id,
    team_id: 'h',
    name: id,
    jersey_number: String(index + 1),
  })),
  action_events: [{ id: 'hit-3', wins_rally: true }],
} as unknown as CoachMatchAnalytics
const [blank] = scoutingRows({
  ...analytics,
  teams: [],
  action_events: [],
  rallies: [{ id: 'r', set_number: 1, ordinal: 1, scoring_team_id: null }],
} as unknown as CoachMatchAnalytics)
const row = (n: number, away: number, target: string | null, set = 1): ScoutRow => ({
  ...blank!,
  rallyId: `r${n}`,
  setNumber: set,
  ordinal: n,
  teamId: 'h',
  hasSet: true,
  setterId: 's',
  hasAttack: target !== null,
  targetId: target,
  attackerId: target,
  attackId: `hit-${n}`,
  seconds: 4,
  setterSeconds: 5.2,
  attackSeconds: target === null ? null : 6.5,
  setPoint: { x: 0.5 - away / 18, y: 0.5 },
})
const rows = [
  row(1, 1, 'b'),
  row(2, 0.5, 'a'),
  row(3, 1.2, 'a', 2),
  row(4, 4, 'b'),
  row(5, 5, null),
]
const sets = { show: 'sets', with: null, set: null, rallyId: null } as const

describe('the balls of a player', () => {
  it('lie by how the serve was received, those for one player together', () => {
    const groups = ballsOf(rows, { id: 'm' }, analytics, 's', sets)
    expect(groups.map(group => [group.kind, group.balls.map(ball => ball.ordinal)])).toEqual([
      ['good', [2, 3, 1]],
      ['poor', [4, 5]],
    ])
    expect(groups[0]!.others).toEqual([
      { id: 'a', number: '2', count: 2 },
      { id: 'b', number: '3', count: 1 },
    ])
    expect(groups[1]!.balls[1]!.other).toBeNull()
    expect(ballsOf(rows, { id: 'm' }, analytics, 's', { ...sets, set: 2 })).toHaveLength(1)
  })

  it('show the attacker what came from whom', () => {
    const groups = ballsOf(rows, { id: 'm' }, analytics, 'b', { ...sets, show: 'hits' })
    expect(groups.map(group => group.balls.map(ball => ball.ordinal))).toEqual([[1], [4]])
    expect(groups[0]!.balls[0]).toMatchObject({ other: { number: '1' }, at: 6.5 })
  })

  it('run from the serve to what became of the attack', () => {
    const [ball] = ballsOf(rows, { id: 'm' }, analytics, 's', sets)[0]!.balls
    expect(ball!.from).toBeCloseTo(1.6)
    expect(ball!.to).toBeCloseTo(8.3)
  })

  it('begin with a point, and play the one that was asked for', () => {
    const groups = ballsOf(rows, { id: 'm' }, analytics, 's', sets)
    expect(ballOnFilm(groups, sets)?.ordinal).toBe(3)
    expect(ballOnFilm(groups, { ...sets, with: 'b' })?.ordinal).toBe(1)
    expect(ballOnFilm(groups, { ...sets, rallyId: 'r4' })?.ordinal).toBe(4)
    expect(ballOnFilm([], sets)).toBeNull()
  })

  it('are part of a scene only when they are a choice that exists', () => {
    const scene = { kind: 'player', rosterEntryId: 's' }
    expect(parseStageScene({ ...scene, balls: sets })).toEqual({ ...scene, balls: sets })
    expect(parseStageScene(scene)).toEqual(scene)
    expect(parseStageScene({ ...scene, balls: { ...sets, show: 'digs' } })).toBeNull()
    expect(parseStageScene({ ...scene, balls: { ...sets, set: '1' } })).toBeNull()
  })
})
