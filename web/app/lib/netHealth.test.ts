import { describe, expect, it, vi } from 'vitest'
import { createNetHealth, netLevel, retryDelay, type NetSnapshot } from './netHealth'

const good: NetSnapshot = {
  online: true,
  socket: 'open',
  rttMs: 40,
  downKbps: 20_000,
  dataAt: 1_000,
  failures: 0,
}

describe('netLevel', () => {
  it.each([
    [{}, 'good'],
    [{ rttMs: null, downKbps: null }, 'good'],
    [{ rttMs: 200 }, 'slow'],
    [{ rttMs: 600 }, 'bad'],
    [{ downKbps: 4_000 }, 'slow'],
    [{ downKbps: 900 }, 'bad'],
    [{ failures: 1 }, 'slow'],
    [{ failures: 2 }, 'bad'],
    [{ failures: 3 }, 'offline'],
    [{ online: false }, 'offline'],
    [{ socket: 'closed' as const }, 'good'],
  ])('%o is %s', (change, level) => {
    expect(netLevel({ ...good, ...change }, 2_000)).toBe(level)
  })
  it('counts a closed socket once the data gets old', () => {
    expect(netLevel({ ...good, socket: 'closed' }, 60_000)).toBe('slow')
    expect(netLevel(good, 60_000)).toBe('good')
  })
})

it('retries after 1, 2, 4, 8 and then 15 seconds, spread by a fifth', () => {
  expect([1, 2, 3, 4, 5, 9].map(count => retryDelay(count, () => 0.5))).toEqual([
    1_000, 2_000, 4_000, 8_000, 15_000, 15_000,
  ])
  expect(retryDelay(2, () => 0)).toBe(1_600)
  expect(retryDelay(2, () => 1)).toBe(2_400)
})

describe('createNetHealth', () => {
  it('uses the median, so one late pong changes nothing', () => {
    const health = createNetHealth()
    for (const rtt of [40, 42, 900, 41, 44]) health.notePong(rtt)
    expect(health.snapshot().rttMs).toBe(42)
  })

  it('measures large or long transfers only, and forgets them', () => {
    let now = 0
    const health = createNetHealth(() => now)
    health.noteTransfer(5_000, 2_000)
    health.noteTransfer(60_000, 50)
    expect(health.snapshot().downKbps).toBeNull()
    health.noteTransfer(170_000, 3_400)
    expect(health.snapshot().downKbps).toBe(400)
    now = 120_000
    expect(health.snapshot().downKbps).toBeNull()
  })

  it('tells its listeners once when the line works again', () => {
    const health = createNetHealth()
    const recovered = vi.fn()
    const stop = health.onRecover(recovered)
    health.noteAnswer()
    expect(recovered).not.toHaveBeenCalled()
    health.noteFailure()
    health.noteFailure()
    health.noteAnswer()
    health.noteAnswer()
    expect(recovered.mock.calls).toEqual([['answer']])
    health.noteOnline(false)
    health.noteOnline(true)
    expect(recovered).toHaveBeenLastCalledWith('online')
    stop()
    health.noteFailure()
    health.noteAnswer()
    expect(recovered).toHaveBeenCalledTimes(2)
  })

  it('reports a socket that came back, not the first one', () => {
    const health = createNetHealth()
    const recovered = vi.fn()
    health.onRecover(recovered)
    health.noteSocket('open')
    expect(recovered).not.toHaveBeenCalled()
    health.notePong(30)
    health.noteSocket('closed')
    expect(health.snapshot().rttMs).toBeNull()
    health.noteSocket('open')
    expect(recovered.mock.calls).toEqual([['socket']])
  })
})
