import { describe, expect, it } from 'vitest'
import {
  closingSide,
  detectSideChanges,
  inferOutcomes,
  piecesNotPlayed,
  playedRallies,
  layoutFromChanges,
  MAX_GAP_US,
  servingSide,
  setsWithoutChange,
  setWinnerSide,
  type OutcomeRally,
} from '../src/domain/rally-outcome.js'
import { lastChosenOutcome } from '../src/services/match-automation.js'
import type { RallySigns } from '../src/domain/rally-signs.js'
import {
  inferHitOutcomes,
  nameFirstTouches,
  sideOfPosition,
  winningHit,
} from '../src/services/coach-analytics.js'

const SECOND = 1_000_000n
const serve = (courtX: number) => ({ courtX, isServe: true })
const signs = (change: Partial<RallySigns> = {}): RallySigns => ({
  flight: null,
  serving: { left: 0, right: 0 },
  celebrating: null,
  landing: null,
  whole: false,
  ...change,
})
const rally = (index: number, change: Partial<OutcomeRally> = {}): OutcomeRally => ({
  id: `r${index}`,
  programId: 'video',
  setNumber: 1,
  startUs: BigInt(index) * 30n * SECOND,
  endUs: BigInt(index) * 30n * SECOND + 10n * SECOND,
  human: null,
  firstContact: serve(index % 2 ? 1.03 : -0.04),
  sidesChanged: false,
  signs: null,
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
  it('waits for the next serve while the match runs, then trusts only signs that agree', () => {
    const last = rally(0, { signs: signs({ celebrating: 'RIGHT', landing: 'RIGHT' }) })
    expect(inferOutcomes([last], false).size).toBe(0)
    expect(inferOutcomes([last, rally(1, { firstContact: null, waiting: true })], true).size).toBe(
      0,
    )
    expect(inferOutcomes([last], true).get('r0')).toEqual({
      side: 'RIGHT',
      basis: 'team_activity',
    })
    for (const alone of [signs({ celebrating: 'RIGHT' }), signs({ landing: 'RIGHT' })])
      expect(inferOutcomes([rally(0, { signs: alone })], true).size).toBe(0)
  })
  it('knows the server from the flight of the ball when nobody was seen at the line', () => {
    const next = rally(1, { firstContact: null, signs: signs({ flight: 'LEFT' }) })
    expect(inferOutcomes([rally(0), next], false).get('r0')).toEqual({
      side: 'LEFT',
      basis: 'next_serve',
    })
  })
  it('only guesses when the signs of the next serve are weak or speak against each other', () => {
    const next = rally(1, { signs: signs({ flight: 'LEFT' }) })
    expect(inferOutcomes([rally(0), next], false).get('r0')).toEqual({
      side: 'LEFT',
      basis: 'team_activity',
    })
    const named = signs({ serving: { left: 0, right: 1.5 } })
    expect(
      inferOutcomes([rally(0), rally(1, { firstContact: null, signs: named })], false).get('r0'),
    ).toEqual({ side: 'RIGHT', basis: 'team_activity' })
  })
  it('trusts a clear next serve also after a long pause, whatever the end looked like', () => {
    const against = signs({ celebrating: 'LEFT', landing: 'LEFT' })
    const next = (after: bigint) =>
      rally(1, { startUs: (10n + after) * SECOND, signs: signs({ flight: 'RIGHT' }) })
    const winner = (after: bigint, end: RallySigns) =>
      inferOutcomes([rally(0, { signs: end }), next(after)], false).get('r0')?.side
    expect(winner(20n, against)).toBe('RIGHT')
    expect(winner(50n, against)).toBe('RIGHT')
    expect(winner(50n, signs())).toBe('RIGHT')
  })
  it('gives the end of a set to a clear leader and fills what was open', () => {
    const set = Array.from({ length: 30 }, (_, index) =>
      rally(
        index,
        index === 5
          ? { noPoint: false, firstContact: null, endUs: 0n }
          : {
              human: index < 24 ? 'LEFT' : 'RIGHT',
            },
      ),
    )
    // Nothing is known about the rally after number 5.
    set[6] = rally(6, { human: 'LEFT', firstContact: null })
    const results = inferOutcomes([...set, rally(30), rally(31, { sidesChanged: true })], true)
    expect(results.has('r5')).toBe(true)
    expect(results.get('r30')).toEqual({ side: 'LEFT', basis: 'set_point' })
    // In the middle of a set the recording may just stop.
    expect(inferOutcomes([...set.slice(0, 15), rally(15)], true).has('r15')).toBe(false)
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
  it('begins a set without a change of sides when the count says so', () => {
    // Left serves and wins 25 rallies in a row; after the break right serves first.
    const won = Array.from({ length: 28 }, (_, index) =>
      rally(index, {
        firstContact: serve(index < 25 ? -0.04 : 1.03),
        startUs: BigInt(index * 30 + (index < 25 ? 0 : 180)) * SECOND,
        endUs: BigInt(index * 30 + (index < 25 ? 0 : 180) + 10) * SECOND,
      }),
    )
    expect(setsWithoutChange(won)).toEqual(['r25'])
    const layout = layoutFromChanges(won, new Set(), new Set(['r25']))
    expect(layout[25]).toEqual({ id: 'r25', setNumber: 2, sidesChanged: false, startsSet: true })
    expect(layout[27]!.setNumber).toBe(2)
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
  it('sees that the side that lost gave the point away', () => {
    const at = (item: ReturnType<typeof hit>, seconds: number) => ({
      ...item,
      anchor_time_us: String(seconds * 1_000_000),
    })
    const out = [at(hit('spike', 'a'), 5), at(hit('receive', 'b'), 5.5)]
    expect(inferHitOutcomes(out, 'b', 7_000_000)[0]!.outcome).toBe('lost')
    // There was more to see: their own attack may be missing.
    expect(inferHitOutcomes(out, 'b', 9_000_000)[0]!.outcome).toBe('unknown')
    expect(inferHitOutcomes([out[0]!, at(hit('set', 'b'), 5.5)], 'b', 7_000_000)[0]!.outcome).toBe(
      'unknown',
    )
    const fault = [at(hit('serve', 'a'), 1), at(hit('receive', 'b'), 2)]
    expect(inferHitOutcomes(fault, 'b', 3_000_000)[0]!.outcome).toBe('lost')
    expect(inferHitOutcomes(fault, 'a', 3_000_000)[0]!.outcome).toBe('won')
  })
  it('credits an attack that was only picked up, and calls that touch a reception', () => {
    const seen = (action: string, team: string, seconds: number) => ({
      ...hit(action, team),
      inferredContact: true,
      anchor_time_us: String(seconds * 1_000_000),
    })
    const named = nameFirstTouches([seen('spike', 'a', 5), seen('set', 'b', 5.4)])
    expect(named.map(item => item.action_key)).toEqual(['spike', 'receive'])
    expect(winningHit(named, 'a', 6_500_000)).toBe(0)
    const twice = [...named, seen('receive', 'b', 6)]
    expect(winningHit(twice, 'a', 7_000_000)).toBe(0)
    expect(winningHit(twice, 'a', 10_000_000)).toBe(-1)
    expect(winningHit([...named, seen('set', 'b', 6)], 'a', 7_000_000)).toBe(-1)
    const byHand = [seen('spike', 'a', 5), { ...seen('set', 'b', 5.4), inferredContact: false }]
    expect(nameFirstTouches(byHand)[1]!.action_key).toBe('set')
  })
  it('keeps human results and unknown rallies', () => {
    expect(inferHitOutcomes([hit('spike', 'a', 'lost')], 'a')[0]!.outcome).toBe('lost')
    expect(inferHitOutcomes([hit('spike', 'a')], null)[0]!.outcome).toBe('unknown')
  })
  it('does not turn a failed hit into a point even if its team won the rally', () => {
    for (const action of ['serve', 'spike']) {
      expect(winningHit([hit(action, 'a', 'lost')], 'a')).toBe(-1)
      expect(winningHit([{ ...hit(action, 'a'), result_key: 'failure' }], 'a')).toBe(-1)
    }
    const attack = { ...hit('spike', 'a', 'won'), result_key: 'success' }
    expect(winningHit([{ ...attack, team_id: null }], null)).toBe(-1)
    expect(winningHit([attack], 'b')).toBe(-1)
    expect(winningHit([attack, hit('spike', 'b', 'lost')], 'a')).toBe(-1)
    const dig = { ...hit('spike', 'b'), inferredContact: true }
    const landing = { ...hit('hit', null), inferredContact: true }
    expect(winningHit([attack, dig, landing], 'a')).toBe(0)
    expect(winningHit([attack, { ...dig, inferredContact: false }, landing], 'a')).toBe(-1)
    expect(winningHit([attack, { ...landing, team_id: 'a' }, landing], 'a')).toBe(-1)
    expect(winningHit([attack, { ...landing, anchor_time_us: '1000000' }], 'a', 6_000_000)).toBe(-1)
  })
  it('allows a weak track association at ground level after a judged kill or a block-out', () => {
    const attack = { ...hit('spike', 'a', 'won'), result_key: 'success', roster_entry_id: 'spiker' }
    const block = hit('block', 'b')
    const floor = {
      ...hit('hit', 'a'),
      inferredContact: true,
      ball_3d: { height_m: 0.16 },
      action_confidence: 0.02,
    }
    expect(winningHit([attack, floor], 'a')).toBe(0)
    expect(
      winningHit(
        [attack, block, { ...floor, action_key: 'receive', roster_entry_id: 'spiker' }],
        'a',
      ),
    ).toBe(0)
    for (const evidence of [
      { inferredContact: false },
      { roster_entry_id: 'teammate' },
      { result_key: 'failure' },
      { action_key: 'set' },
      { ball_3d: { height_m: 1.2 } },
      { ball_3d: { height_m: null } },
      { action_confidence: null },
      { action_confidence: 0.8 },
    ]) {
      expect(winningHit([attack, block, { ...floor, ...evidence }], 'a')).toBe(-1)
    }
    expect(winningHit([attack, hit('receive', 'b'), floor], 'a')).toBe(-1)
    expect(winningHit([attack, hit('block', 'a'), floor], 'a')).toBe(-1)
    expect(winningHit([attack, block, floor], 'b')).toBe(-1)
    expect(winningHit([hit('spike', 'a'), block, floor], 'a')).toBe(-1)
    expect(winningHit([{ ...attack, result_key: 'failure' }, block, floor], 'a')).toBe(-1)
  })
  it('separates an ace from a successful serve followed by play', () => {
    const serve = { ...hit('serve', 'a', 'won'), result_key: 'success' }
    const failed = { ...hit('receive', 'b', 'lost'), result_key: 'failure' }
    const landing = { ...hit('hit', 'a'), roster_entry_id: null }
    expect(winningHit([serve, failed], 'a')).toBe(0)
    expect(winningHit([serve, failed, landing], 'a')).toBe(0)
    expect(winningHit([serve, failed, hit('hit', null)], 'a')).toBe(0)
    expect(winningHit([serve, failed, { ...landing, roster_entry_id: 'player' }], 'a')).toBe(-1)
    expect(winningHit([serve, failed, landing], 'b')).toBe(-1)
    expect(winningHit([serve, hit('receive', 'b', 'won')], 'a')).toBe(-1)
    expect(winningHit([serve, hit('set', 'b')], 'a')).toBe(-1)
    expect(winningHit([serve, failed, hit('set', 'b')], 'a')).toBe(-1)
    expect(winningHit([serve, hit('receive', 'b'), hit('hit', null)], 'a')).toBe(-1)
    expect(winningHit([serve, failed, landing, hit('hit', 'b')], 'a')).toBe(-1)
  })
  it('reads the side from the position only away from the net', () => {
    expect(sideOfPosition(0.3)).toBe('left')
    expect(sideOfPosition(0.7)).toBe('right')
    expect(sideOfPosition(0.5)).toBeNull()
    expect(sideOfPosition(null)).toBeNull()
  })
})

it('knows the server from who received when the serve was not seen', () => {
  const received = (courtX: number) => servingSide({ courtX, isServe: false, isReception: true })
  expect([received(0.2), received(0.85), received(0.52)]).toEqual(['RIGHT', 'LEFT', null])
})

describe('pieces that are no rally', () => {
  const piece = (id: string, start: number, end: number, more = {}) => ({
    id,
    startUs: BigInt(start * 1_000_000),
    endUs: BigInt(end * 1_000_000),
    startsSet: false,
    touched: true as boolean | null,
    ...more,
  })
  const found = (...pieces: ReturnType<typeof piece>[]) => [...piecesNotPlayed(pieces)]
  it('leaves out what nobody touched, but not what still waits for its analysis', () => {
    expect(
      found(
        piece('a', 0, 10),
        piece('b', 30, 40, { touched: false }),
        piece('c', 60, 70, { touched: null }),
      ),
    ).toEqual(['b'])
  })
  it('leaves out the balls between two sets, not those before a time-out', () => {
    expect(
      found(
        piece('a', 0, 10),
        piece('b', 150, 160),
        piece('warm1', 200, 210, { startsSet: true }),
        piece('warm2', 250, 270),
        piece('c', 440, 450),
        piece('d', 470, 480),
        piece('e', 500, 510),
        piece('f', 640, 650),
      ).toSorted(),
    ).toEqual(['a', 'warm1', 'warm2'])
  })
  it('leaves out the serves that are practised right before a set', () => {
    expect(
      found(
        piece('last', 0, 10, { touches: 1 }),
        piece('try1', 100, 104, { touches: 1 }),
        piece('try2', 125, 129, { touches: 2 }),
        piece('first', 190, 200, { startsSet: true, touches: 7 }),
        piece('ace', 220, 224, { touches: 1 }),
      ),
    ).toEqual(expect.not.arrayContaining(['last', 'first', 'ace']))
    expect(
      found(
        piece('last', 0, 10, { touches: 1 }),
        piece('try1', 100, 104, { touches: 1 }),
        piece('try2', 125, 129, { touches: 2 }),
        piece('first', 190, 200, { startsSet: true, touches: 7 }),
      ).toSorted(),
    ).toEqual(['try1', 'try2'])
  })
  it('gives the point by the next real serve and keeps the side change', () => {
    const rally = (id: string, courtX: number, sidesChanged = false) => ({
      id,
      programId: 'p',
      setNumber: 1,
      startUs: 0n,
      endUs: 0n,
      human: null,
      firstContact: { courtX, isServe: true },
      sidesChanged,
      signs: null,
    })
    const all = [rally('a', 0), rally('practice', 0, true), rally('b', 1)]
    const played = playedRallies(all, new Set(['practice']))
    expect(played.map(item => [item.id, item.sidesChanged])).toEqual([
      ['a', false],
      ['b', true],
    ])
    // The ball that was only practised came from the left; the next real serve from the right.
    const straight = [rally('a', 0), rally('practice', 0), rally('b', 1)]
    const point = (left: string[]) =>
      inferOutcomes(playedRallies(straight, new Set(left)), false).get('a')?.side
    expect(point([])).toBe('LEFT')
    expect(point(['practice'])).toBe('RIGHT')
  })
})
