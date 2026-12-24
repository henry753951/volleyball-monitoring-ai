import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CoachReadCache,
  coachContentHash,
  readCoachDocument,
} from '../src/services/coach-read-cache.js'

const identity = { id: 'coach-1', role: UserRole.COACH }

function setup(allowed = true) {
  const findFirst = vi.fn().mockResolvedValue(allowed ? { id: 'match-1' } : null)
  const cache = new CoachReadCache(1_000)
  let score = 1
  const load = vi.fn(async () => ({ score }))
  const ask = (knownHash: string, profile = 'tracks') =>
    readCoachDocument({
      database: { match: { findFirst } } as unknown as PrismaClient,
      cache,
      identity,
      matchId: 'match-1',
      kind: 'state',
      profile,
      knownHash,
      load,
    })
  return { ask, cache, findFirst, load, setScore: (value: number) => (score = value) }
}

describe('coach document for a caller that knows its last answer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('gives the hash on the first request and only "unchanged" after it', async () => {
    const { ask, setScore } = setup()
    const hash = coachContentHash({ score: 1 })
    expect(await ask('')).toEqual({ score: 1, profile: 'tracks', content_hash: hash })
    expect(await ask(hash)).toEqual({ unchanged: true, content_hash: hash })

    setScore(2)
    await vi.advanceTimersByTimeAsync(1_001)
    expect(await ask(hash)).toEqual({
      score: 2,
      profile: 'tracks',
      content_hash: coachContentHash({ score: 2 }),
    })
  })

  it('reads once for viewers that ask together, and again per profile', async () => {
    const { ask, load } = setup()
    await Promise.all([ask(''), ask(''), ask('x')])
    expect(load).toHaveBeenCalledTimes(1)
    await ask('', 'coach')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('never serves an answer from before a push, even one still being read', async () => {
    const { ask, cache, load, setScore } = setup()
    let release = () => {}
    load.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => (release = resolve))
      return { score: 1 }
    })
    const slow = ask('')
    await vi.advanceTimersByTimeAsync(0)
    setScore(2)
    cache.invalidate('match-1')
    expect(await ask('')).toMatchObject({ score: 2 })
    release()
    expect(await slow).toMatchObject({ score: 1 })
    expect(await ask('')).toMatchObject({ score: 2 })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('gives the annotation desk its own change at once', async () => {
    const { ask, setScore } = setup()
    const before = (await ask('', 'annotation')) as { content_hash: string }
    setScore(2)
    await vi.advanceTimersByTimeAsync(400)
    expect(await ask(before.content_hash, 'annotation')).toMatchObject({ score: 2 })
  })

  it('checks membership on every request, also when the answer is shared', async () => {
    const { ask, findFirst, load } = setup()
    await ask('')
    findFirst.mockResolvedValueOnce(null)
    expect(await ask('')).toBeNull()
    expect(findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'match-1', members: { some: { userId: 'coach-1' } } },
      }),
    )
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('does not keep a failed read', async () => {
    const { ask, load } = setup()
    load.mockRejectedValueOnce(new Error('database away'))
    await expect(ask('')).rejects.toThrow('database away')
    expect(await ask('')).toMatchObject({ score: 1 })
  })
})
