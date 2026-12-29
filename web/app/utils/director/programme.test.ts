import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import {
  BOARD_MS,
  createProgramme,
  liveState,
  LONG_PAUSE_MS,
  NEWS_MS,
  programmeText,
  stillOpen,
} from './programme'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function screen() {
  const at = { air: 'live', played: false, hands: false }
  const shown: string[] = []
  const put = (what: string) => {
    at.air = what
    shown.push(what)
  }
  const programme = createProgramme({
    free: () => !at.hands && (at.air === 'live' || at.air.startsWith('board')),
    inPlay: () => at.played,
    automatic: () => at.air !== 'live',
    settled: () => new Promise(resolve => setTimeout(resolve, 1_000)),
    play: id => put(id),
    board: scene => put(`board ${scene.kind}`),
    live: () => put('live'),
  })
  return {
    shown,
    at,
    programme,
    /** The replay has ended. */
    over() {
      at.air = 'live'
      void programme.go()
    },
    ball(played: boolean) {
      at.played = played
      programme.turned()
    },
  }
}

describe('the programme without anybody at the desk', () => {
  it('never leaves a rally that is being played, and shows the replay in the pause after it', async () => {
    const { programme, shown, ball } = screen()
    ball(true)
    programme.add(['a'])
    await vi.advanceTimersByTimeAsync(9_000)
    expect(shown).toEqual([])
    ball(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shown).toEqual(['a'])
  })

  it('comes back to the match when somebody serves', async () => {
    const { programme, shown, ball } = screen()
    programme.add(['a'])
    await vi.advanceTimersByTimeAsync(1_000)
    ball(true)
    expect(shown).toEqual(['a', 'live'])
  })

  it('plays two rallies one after the other, each once', async () => {
    const { programme, shown, over } = screen()
    programme.add(['a', 'b'])
    await vi.advanceTimersByTimeAsync(8_000)
    expect(shown).toEqual(['a'])
    over()
    over()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(shown).toEqual(['a', 'b'])
  })

  it('forgets what is no longer news', async () => {
    const { programme, shown, ball } = screen()
    ball(true)
    programme.add(['a', 'b', 'c'])
    await vi.advanceTimersByTimeAsync(NEWS_MS + 1)
    programme.add(['d'])
    ball(false)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(shown).toEqual(['d'])
  })

  it('fills a long pause with boards until something new comes or somebody serves', async () => {
    const { programme, shown, ball } = screen()
    ball(false)
    await vi.advanceTimersByTimeAsync(LONG_PAUSE_MS + BOARD_MS)
    expect(shown).toEqual(['board sets', 'board leaders'])
    programme.add(['a'])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shown.at(-1)).toBe('a')
    ball(true)
    expect(shown.at(-1)).toBe('live')
    await vi.advanceTimersByTimeAsync(LONG_PAUSE_MS * 2)
    expect(shown.at(-1)).toBe('live')
  })

  it('puts no board over a match of which nobody can tell whether it is played', async () => {
    const { programme, shown, at } = screen()
    at.played = null as never
    void programme.go()
    await vi.advanceTimersByTimeAsync(LONG_PAUSE_MS * 3)
    programme.add(['a'])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(shown).toEqual(['a'])
  })

  it('leaves the screen to whoever takes it', async () => {
    const { programme, shown, at, ball } = screen()
    at.hands = true
    programme.add(['a'])
    ball(false)
    await vi.advanceTimersByTimeAsync(LONG_PAUSE_MS * 2)
    expect(shown).toEqual([])
  })
})

it('counts only the newest rallies without an analysis as still to come', () => {
  const rally = (id: string, status: string) =>
    ({ id, submission: { analysis: { status } } }) as unknown as CoachRally
  const ids = (states: string) =>
    stillOpen([...states].map((c, i) => rally(String(i), c === 'x' ? 'completed' : 'queued'))).map(
      item => item.id,
    )
  expect(ids('x-xx--')).toEqual(['4', '5'])
  expect(ids('xx')).toEqual([])
  expect(ids('------')).toEqual(['3', '4', '5'])
})

it('says what happens on the court and what the system does, never a score', () => {
  const match = (in_play: boolean, step: string | null) =>
    ({
      in_play,
      rallies: [{ id: 'r7', display_set_number: 2, display_ordinal: 7, work: step && { step } }],
    }) as unknown as CoachMatchState['match']
  expect(liveState(match(true, 'analysis'), true)).toEqual({
    now: '第 8 球進行中',
    work: '第 7 球回放準備中',
    rallyId: 'r7',
  })
  expect(liveState(match(false, 'serve'), false)).toMatchObject({ now: '等待發球', work: '' })
  expect(programmeText(match(true, null), { kind: 'live' }, false)).toBe('一直播現場，回放自己挑')
  expect(programmeText(match(false, null), { kind: 'rally', rallyId: 'r7' }, true)).toContain(
    '切回現場',
  )
})
