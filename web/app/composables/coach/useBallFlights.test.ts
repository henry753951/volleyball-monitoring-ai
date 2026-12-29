import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { hitsKey, useBallFlights } from './useBallFlights'

const hit = (id: string, action_key: string, anchor_time_us = '1') =>
  ({ id, action_key, anchor_time_us, analysis_run_id: 'run' }) as never
const request = vi.fn(async () => Response.json({ data: { coachBallFlights: [] } }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('sees a hit that is moved or called something else', () => {
  const before = hitsKey([hit('a', 'receive'), hit('b', 'spike')])
  expect(hitsKey([hit('a', 'receive'), hit('b', 'spike')])).toBe(before)
  expect(hitsKey([hit('a', 'spike'), hit('b', 'spike')])).not.toBe(before)
  expect(hitsKey([hit('a', 'receive', '9'), hit('b', 'spike')])).not.toBe(before)
  expect(hitsKey([])).toBe('')
})

it('asks once more after a change that came right behind the last question', async () => {
  const events = shallowRef([hit('a', 'receive')])
  const scope = effectScope()
  scope.run(() =>
    useBallFlights('m', () => ({ action_events: events.value }) as unknown as CoachMatchAnalytics),
  )
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledTimes(1)
  for (const kind of ['spike', 'set', 'block']) {
    events.value = [hit('a', kind)]
    await nextTick()
  }
  await vi.advanceTimersByTimeAsync(10_000)
  expect(request).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(11_000)
  expect(request).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(request).toHaveBeenCalledTimes(2)
  scope.stop()
})
