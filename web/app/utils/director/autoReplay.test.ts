import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CoachRally } from '~/lib/coach/coachDomain'
import { AUTO_WITHIN_MS, createAutoReplay, stillOpen } from './autoReplay'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function screen() {
  let free = true
  const played: string[] = []
  const auto = createAutoReplay({
    free: () => free,
    settled: () => new Promise(resolve => setTimeout(resolve, 1_000)),
    play(id) {
      played.push(id)
      free = false
    },
  })
  return {
    played,
    add: auto.add,
    back() {
      free = true
      void auto.go()
    },
    busy: () => (free = false),
  }
}

it('plays two rallies that finish together one after the other, each once', async () => {
  const { played, add, back } = screen()
  add(['a', 'b'])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(played).toEqual(['a'])
  await vi.advanceTimersByTimeAsync(10_000)
  expect(played).toEqual(['a'])
  back()
  back()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(played).toEqual(['a', 'b'])
  back()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(played).toEqual(['a', 'b'])
})

it('keeps the newest and forgets what is no longer news', async () => {
  const { played, add, back, busy } = screen()
  busy()
  add(['a', 'b', 'c'])
  await vi.advanceTimersByTimeAsync(AUTO_WITHIN_MS + 1)
  add(['d'])
  back()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(played).toEqual(['d'])
})

it('waits again when a scene was taken while the picture settled', async () => {
  const { played, add, back, busy } = screen()
  add(['a'])
  busy()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(played).toEqual([])
  back()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(played).toEqual(['a'])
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
