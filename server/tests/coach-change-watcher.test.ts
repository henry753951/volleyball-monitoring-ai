import type { PrismaClient } from '@volleyball-monitoring/db'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCoachChangeWatcher } from '../src/realtime/coach-change-watcher.js'
import { CoachMatchEventHub } from '../src/realtime/coach-ws.js'

function setup() {
  const rally = {
    id: 'rally-1',
    matchId: 'match-1',
    processingStatus: 'AI_PROCESSING',
    voidedAt: null as Date | null,
  }
  const rows = {
    rallies: [rally] as Array<Record<string, unknown>>,
    matches: [] as Array<Record<string, unknown>>,
    associations: [] as Array<Record<string, unknown>>,
  }
  const findRallies = vi.fn(async () => rows.rallies.map(row => ({ ...row })))
  const database = {
    rally: { findMany: findRallies },
    match: { findMany: async () => rows.matches.map(row => ({ ...row })) },
    matchSet: { findMany: async () => [] },
    analysisContactAssociationJob: { findMany: async () => rows.associations },
  } as unknown as PrismaClient
  const audience = { present: true }
  const publish = vi.fn()
  const onError = vi.fn()
  const watcher = createCoachChangeWatcher({
    database,
    hasAudience: () => audience.present,
    intervalMs: 1_000,
    onError,
    publish,
  })
  return { audience, findRallies, onError, publish, rally, rows, watcher }
}

afterEach(() => vi.useRealTimers())

describe('coach change watcher', () => {
  it('reports a finished analysis once, and not what was there before', async () => {
    const { publish, rally, watcher } = setup()
    await watcher.check()
    await watcher.check()
    expect(publish).not.toHaveBeenCalled()
    rally.processingStatus = 'COMPLETED'
    await watcher.check()
    await watcher.check()
    expect(publish.mock.calls).toEqual([['match-1']])
  })

  it('reports one push for a match with several changes', async () => {
    const { publish, rally, rows, watcher } = setup()
    await watcher.check()
    rally.voidedAt = new Date(1)
    rows.matches = [{ id: 'match-1', title: 'A', status: 'LIVE', identityRevision: 2n }]
    rows.associations = [
      { id: 'job-1', analysisRun: { submission: { rally: { matchId: 'match-1' } } } },
    ]
    await watcher.check()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('asks the database nothing while nobody listens and starts again from a baseline', async () => {
    const { audience, findRallies, publish, rally, watcher } = setup()
    await watcher.check()
    audience.present = false
    await watcher.check()
    expect(findRallies).toHaveBeenCalledTimes(1)
    rally.processingStatus = 'COMPLETED'
    audience.present = true
    await watcher.check()
    expect(publish).not.toHaveBeenCalled()
  })

  it('keeps going after a failed look and ends on stop', async () => {
    vi.useFakeTimers()
    const { findRallies, onError, publish, rally, watcher } = setup()
    watcher.start()
    await vi.advanceTimersByTimeAsync(1_000)
    findRallies.mockRejectedValueOnce(new Error('database away'))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(onError).toHaveBeenCalledTimes(1)
    rally.processingStatus = 'COMPLETED'
    await vi.advanceTimersByTimeAsync(1_000)
    expect(publish).toHaveBeenCalledTimes(1)
    watcher.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(findRallies).toHaveBeenCalledTimes(3)
  })
})

describe('coach event hub', () => {
  it('clears stored answers before it tells the pages', () => {
    const order: string[] = []
    const hub = new CoachMatchEventHub(matchId => order.push(`clear ${matchId}`))
    expect(hub.audience).toBe(0)
    const leave = hub.subscribe(event => order.push(event.reason))
    expect(hub.audience).toBe(1)
    hub.publish('match-1', 'analysis_state_updated')
    leave()
    expect(hub.audience).toBe(0)
    expect(order).toEqual(['clear match-1', 'analysis_state_updated'])
  })
})
