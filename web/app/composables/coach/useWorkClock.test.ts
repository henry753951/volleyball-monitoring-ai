import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import type { RallyStory } from '~/utils/match/rallyStory'
import { aboutSeconds, useWorkClock } from './useWorkClock'

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }))
afterEach(() => vi.useRealTimers())
const story = (left_s: number | null, total_s: number | null = null) =>
  ({ rallyId: 'r', work: { step: 'analysis', left_s, total_s } }) as RallyStory

it('counts down between two answers and never runs back', async () => {
  const scope = effectScope()
  const stories = shallowRef<RallyStory[]>([story(60, 80)])
  const clock = scope.run(() => useWorkClock(() => stories.value))!
  expect(clock.left('r')).toBe(60)
  expect(clock.done('r')).toBeCloseTo(0.25)
  vi.advanceTimersByTime(20_000)
  expect(clock.left('r')).toBe(40)
  expect(clock.done('r')).toBeCloseTo(0.5)
  stories.value = [story(60, 80)]
  await nextTick()
  expect(clock.left('r')).toBe(60)
  expect(clock.done('r')!).toBeGreaterThanOrEqual(0.49)
  vi.advanceTimersByTime(90_000)
  expect(clock.left('r')).toBe(0)
  // Only the result itself says that it is over.
  expect(clock.done('r')).toBe(0.96)
  stories.value = [{ ...story(null), work: null }]
  await nextTick()
  expect(clock.left('r')).toBeNull()
  scope.stop()
})

it('tells an estimate in steps', () => {
  expect([null, 3, 12, 58, 95, 130].map(aboutSeconds)).toEqual([
    '',
    '快好了',
    '約 15 秒',
    '約 60 秒',
    '約 1.5 分',
    '約 2 分',
  ])
})
