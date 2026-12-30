import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import {
  agoWords,
  comingNext,
  createProgramme,
  isTold,
  liveState,
  MOST_BEHIND,
  PATIENCE_MS,
  programmeText,
} from './programme'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function screen() {
  const at = { air: 'auto' }
  const shown: string[] = []
  const programme = createProgramme({
    free: () => at.air === 'auto',
    settled: () => new Promise(resolve => setTimeout(resolve, 1_000)),
    play(id) {
      at.air = id
      shown.push(id)
    },
  })
  return {
    shown,
    at,
    programme,
    /** The rally and its replays are over: the score waits again. */
    over() {
      at.air = 'auto'
      void programme.go()
    },
  }
}

describe('the programme that runs a rally behind', () => {
  it('plays every rally once, one after the other', async () => {
    const { programme, shown, over } = screen()
    programme.add(['a', 'b'])
    programme.add(['b'])
    await vi.advanceTimersByTimeAsync(8_000)
    expect(shown).toEqual(['a'])
    expect(programme.behind()).toBe(true)
    over()
    over()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(shown).toEqual(['a', 'b'])
    expect(programme.behind()).toBe(false)
  })
  it('catches up when it fell far behind', async () => {
    const { programme, shown } = screen()
    programme.add(['a', 'b', 'c', 'd', 'e'])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shown).toEqual([['a', 'b', 'c', 'd', 'e'].at(-MOST_BEHIND)])
  })
  it('leaves the screen to whoever takes it, and goes on afterwards', async () => {
    const { programme, shown, at, over } = screen()
    at.air = 'sets'
    programme.add(['a'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(shown).toEqual([])
    over()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shown).toEqual(['a'])
  })
})

const rally = (id: string, more: object = {}) =>
  ({
    id,
    display_set_number: 1,
    display_ordinal: Number(id),
    scoring_team_id: 'us',
    submission: { submitted_at: '2026-12-30T10:00:00Z', analysis: { status: 'completed' } },
    ...more,
  }) as unknown as CoachRally
const match = (rallies: CoachRally[], in_play?: boolean) =>
  ({ rallies, in_play }) as unknown as CoachMatchState['match']

it('tells a rally when it is known who won it, or nobody will know soon', () => {
  expect(isTold(rally('1'), 0)).toBe(true)
  const open = rally('1', { scoring_team_id: null, work: { step: 'serve' } })
  expect(isTold(open, 0)).toBe(false)
  expect(isTold(open, PATIENCE_MS)).toBe(true)
  const working = { submission: { analysis: { status: 'processing' } } }
  expect(isTold(rally('1', working), PATIENCE_MS)).toBe(false)
})

it('says what comes next and how old the score is', () => {
  const working = rally('2', { work: { step: 'analysis' } })
  expect(comingNext(match([rally('1'), working]), '1', true)).toEqual({
    head: '下一球：第 2 球',
    step: '分析中',
    rallyId: '2',
  })
  expect(comingNext(match([rally('1')], true), '1', true)).toMatchObject({
    head: '等待下一球',
    step: '正在打',
  })
  expect(comingNext(match([rally('1')]), '1', false).head).toBe('比賽結束')
  const at = Date.parse('2026-12-30T10:00:00Z')
  expect(agoWords(rally('1'), at + 20_000)).toBe('剛剛')
  expect(agoWords(rally('1'), at + 190_000)).toBe('3 分鐘前')
  expect(agoWords(null, at)).toBe('')
})

it('says what happens on the court and what the system does, never a score', () => {
  const busy = rally('7', { work: { step: 'analysis' } })
  expect(liveState(match([busy], true))).toEqual({
    now: '第 8 球進行中',
    work: '第 7 球分析中',
    rallyId: '7',
  })
  const waits = rally('7', { work: { step: 'serve' } })
  expect(liveState(match([waits], false))).toMatchObject({ now: '等待發球', work: '' })
  expect(programmeText(match([]), { kind: 'live' }, false)).toBe('停在直播，回放自己挑')
  expect(programmeText(match([busy]), { kind: 'auto' }, true)).toBe('下一球分析好就播')
})
