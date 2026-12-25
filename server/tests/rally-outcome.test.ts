import { describe, expect, it } from 'vitest'
import {
  celebratingSide,
  closingSide,
  detectSideChanges,
  inferOutcomes,
  layoutFromChanges,
  MAX_GAP_US,
  servingSide,
  setWinnerSide,
  type OutcomeRally,
} from '../src/domain/rally-outcome.js'
import { lastChosenOutcome } from '../src/services/match-automation.js'
import { inferHitOutcomes, sideOfPosition } from '../src/services/coach-analytics.js'

const SECOND = 1_000_000n
const serve = (courtX: number) => ({ courtX, isServe: true })
const rally = (index: number, change: Partial<OutcomeRally> = {}): OutcomeRally => ({
  id: `r${index}`,
  programId: 'video',
  setNumber: 1,
  startUs: BigInt(index) * 30n * SECOND,
  endUs: BigInt(index) * 30n * SECOND + 10n * SECOND,
  human: null,
  firstContact: serve(index % 2 ? 1.03 : -0.04),
  sidesChanged: false,
  teamActivity: null,
  ...change,
})

describe('who served', () => {
  it('needs a player at the baseline', () => {
    expect(servingSide(serve(-0.1))).toBe('LEFT')
    expect(servingSide(serve(0.93))).toBe('RIGHT')
    expect(servingSide(serve(0.3))).toBeNull()
    expect(servingSide(null)).toBeNull()
  })
  it('does not take a deep receiver for a server', () => {
    expect(servingSide({ courtX: 0.1, isServe: false })).toBeNull()
    expect(servingSide({ courtX: -0.1, isServe: false })).toBe('LEFT')
  })
})

describe('who won', () => {
  it('gives the point to the team that serves next', () => {
    const results = inferOutcomes([rally(0), rally(1), rally(2)], true)
    expect(results.get('r0')).toEqual({ side: 'RIGHT', basis: 'next_serve' })
    expect(results.get('r1')).toEqual({ side: 'LEFT', basis: 'next_serve' })
    expect(results.has('r2')).toBe(false)
  })
  it('never touches a human decision', () => {
    expect(inferOutcomes([rally(0, { human: 'LEFT' }), rally(1)], true).has('r0')).toBe(false)
  })
  it('stays open when a rally may be missing in between', () => {
    const late = rally(1, { startUs: 11n * SECOND + MAX_GAP_US })
    expect(inferOutcomes([rally(0), late], true).size).toBe(0)
    expect(inferOutcomes([rally(0), rally(1, { programId: 'other' })], true).size).toBe(0)
  })
  it('waits for the next serve while the match runs, then falls back to the celebration', () => {
    const last = rally(0, { teamActivity: 'RIGHT' })
    expect(inferOutcomes([last], false).size).toBe(0)
    expect(inferOutcomes([last], true).get('r0')).toEqual({
      side: 'RIGHT',
      basis: 'team_activity',
    })
  })
  it('gives the last point of a set to the only team that could close it', () => {
    const won = (index: number) => rally(index, { human: 'LEFT' })
    const set = Array.from({ length: 24 }, (_, index) => won(index))
    const results = inferOutcomes([...set, rally(24), rally(25, { sidesChanged: true })], true)
    expect(results.get('r24')).toEqual({ side: 'LEFT', basis: 'set_point' })
    expect(closingSide(1, 24, 24)).toBeNull()
    expect(closingSide(5, 14, 10)).toBe('LEFT')
  })
  it('leaves a rally alone when a person said there is no point', () => {
    expect(inferOutcomes([rally(0, { noPoint: true }), rally(1)], true).has('r0')).toBe(false)
  })
  it('follows the set winner a person named, whatever the count says', () => {
    const results = inferOutcomes([rally(0, { setWinner: 'LEFT' }), rally(1)], true)
    expect(results.get('r0')).toEqual({ side: 'LEFT', basis: 'set_point' })
  })
  it('names the side before the change when teams swap inside the fifth set', () => {
    const results = inferOutcomes(
      [rally(0, { setNumber: 5 }), rally(1, { setNumber: 5, sidesChanged: true })],
      true,
    )
    expect(results.get('r0')).toEqual({ side: 'LEFT', basis: 'next_serve' })
  })
})

describe('celebration', () => {
  const frames = (label: string, from: number, count = 20) =>
    Array.from({ length: count }, (_, index) => ({
      frame_index: from + index * 5,
      label,
      confidence: 0.9,
    }))
  it('counts only a clear majority at the end of the clip', () => {
    expect(celebratingSide(frames('r_winpoint', 500), 600, 10)).toBe('RIGHT')
    expect(celebratingSide(frames('r_winpoint', 0), 600, 10)).toBeNull()
    expect(
      celebratingSide([...frames('r_winpoint', 500), ...frames('l_winpoint', 500, 10)], 600, 10),
    ).toBeNull()
    expect(celebratingSide([], 0, 0)).toBeNull()
  })
})

describe('side changes', () => {
  const red = [1, 0.1, 0]
  const white = [0, 0.1, 1]
  const looks = (pattern: string) =>
    [...pattern].map((mark, index) => ({
      id: `r${index}`,
      left: mark === '.' ? null : mark === '-' ? red : white,
      right: mark === '.' ? null : mark === '-' ? white : red,
    }))
  it('reports the first rally of each arrangement', () => {
    expect(detectSideChanges(looks('---xxxx.xx---'))).toEqual(['r3', 'r10'])
  })
  it('ignores one odd clip and waits for a second one', () => {
    expect(detectSideChanges(looks('---x---'))).toEqual([])
    expect(detectSideChanges(looks('---x'))).toEqual([])
    expect(detectSideChanges([])).toEqual([])
  })
})

describe('sets', () => {
  it('ends a set with every change of sides, except inside the fifth', () => {
    const rallies = Array.from({ length: 6 }, (_, index) => ({ id: `r${index}` }))
    const layout = layoutFromChanges(rallies, new Set(['r1', 'r2', 'r3', 'r4', 'r5']))
    expect(layout.map(item => item.setNumber)).toEqual([1, 2, 3, 4, 5, 5])
    expect(layout[5]).toMatchObject({ sidesChanged: true, startsSet: false })
  })
  it('gives the set to the last point, else to the leader', () => {
    const set = [rally(0, { human: 'LEFT' }), rally(1, { human: 'LEFT' }), rally(2)]
    expect(setWinnerSide(set, new Map([['r2', { side: 'RIGHT' as const }]]), 2)).toBe('RIGHT')
    expect(setWinnerSide(set, new Map(), 2)).toBe('LEFT')
    expect(setWinnerSide([rally(0)], new Map(), 0)).toBeNull()
  })
})

describe('a deliberate unknown', () => {
  const chosen = (score_resolution: string) => ({
    operationKind: 'SET_RALLY_OUTCOME',
    payload: { score_resolution },
  })
  const create = { operationKind: 'CREATE_CORRECTION_DRAFT', payload: {} }
  const cancel = { operationKind: 'CANCEL_CORRECTION_DRAFT', payload: {} }
  it('ignores what was chosen in a cancelled correction', () => {
    expect(lastChosenOutcome([])).toBeNull()
    const moved = { operationKind: 'MOVE_RALLY_CUT', payload: { edge: 'start' } }
    expect(lastChosenOutcome([create, moved, chosen('unknown')])).toBeNull()
    expect(lastChosenOutcome([chosen('unknown'), create, moved, chosen('unknown')])).toBe('unknown')
    expect(lastChosenOutcome([create, chosen('unknown'), cancel])).toBeNull()
    expect(lastChosenOutcome([chosen('unknown'), create, chosen('resolved'), cancel])).toBe(
      'unknown',
    )
    expect(lastChosenOutcome([chosen('resolved'), create, chosen('unknown')])).toBe('unknown')
  })
})

describe('hits nobody judged', () => {
  const hit = (action_key: string, team_id: string | null, outcome = 'unknown') => ({
    action_key,
    team_id,
    outcome,
  })
  it('credits the last attack of the winner', () => {
    const hits = [hit('serve', 'b', 'won'), hit('receive', 'a'), hit('set', 'a'), hit('spike', 'a')]
    expect(inferHitOutcomes(hits, 'a').map(item => item.outcome)).toEqual([
      'won',
      'won',
      'unknown',
      'won',
    ])
    expect(inferHitOutcomes(hits, 'b')[3]!.outcome).toBe('lost')
  })
  it('leaves an attack open when the other side still touched the ball and won', () => {
    const hits = [hit('spike', 'a'), hit('receive', 'b')]
    expect(inferHitOutcomes(hits, 'b')[0]!.outcome).toBe('unknown')
    expect(inferHitOutcomes(hits, 'a').map(item => item.outcome)).toEqual(['won', 'lost'])
  })
  it('gives no point to a serve or an attack that was played on', () => {
    // Received, set and played back: the attack of the winner was not seen.
    const played = [hit('serve', 'a'), hit('receive', 'b'), hit('set', 'b'), hit('receive', 'b')]
    expect(inferHitOutcomes(played, 'a')[0]!.outcome).toBe('unknown')
    // Blocked and dug up again.
    const blocked = [hit('spike', 'a'), hit('block', 'b'), hit('receive', 'a')]
    expect(inferHitOutcomes(blocked, 'a')[0]!.outcome).toBe('unknown')
    // One touch that failed is a point.
    expect(inferHitOutcomes([hit('serve', 'a'), hit('receive', 'b')], 'a')[0]!.outcome).toBe('won')
    // Long after the last touch that was seen the ball was still in play.
    const timed = [{ ...hit('spike', 'a'), anchor_time_us: '5000000' }]
    expect(inferHitOutcomes(timed, 'a', 8_000_000)[0]!.outcome).toBe('won')
    expect(inferHitOutcomes(timed, 'a', 12_000_000)[0]!.outcome).toBe('unknown')
  })
  it('keeps human results and unknown rallies', () => {
    expect(inferHitOutcomes([hit('spike', 'a', 'lost')], 'a')[0]!.outcome).toBe('lost')
    expect(inferHitOutcomes([hit('spike', 'a')], null)[0]!.outcome).toBe('unknown')
  })
  it('reads the side from the position only away from the net', () => {
    expect(sideOfPosition(0.3)).toBe('left')
    expect(sideOfPosition(0.7)).toBe('right')
    expect(sideOfPosition(0.5)).toBeNull()
    expect(sideOfPosition(null)).toBeNull()
  })
})
