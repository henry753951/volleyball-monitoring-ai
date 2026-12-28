import { describe, expect, it } from 'vitest'
import { rallyWork, type WorkRally } from '../src/domain/rally-work.js'

const now = new Date('2026-12-28T08:00:00Z')
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1_000)
const rally = (id: string, more: Partial<WorkRally> = {}): WorkRally => ({
  id,
  analysedAt: null,
  failed: false,
  clipReady: true,
  clipSeconds: 10,
  queuedAt: null,
  startedAt: null,
  settled: false,
  notPlayed: false,
  ...more,
})
const done = { analysedAt: ago(300) }

describe('how far a rally is', () => {
  it('names the step and counts what has to be done before', () => {
    const work = rallyWork(
      [rally('old'), rally('running', { startedAt: ago(42) }), rally('new', { clipReady: false })],
      true,
      now,
    )
    expect(work.get('running')).toEqual({ step: 'analysis', left_s: 30, total_s: 84 })
    // The newest goes first.
    expect(work.get('new')).toMatchObject({ step: 'clip', left_s: 99 })
    expect(work.get('old')).toMatchObject({ step: 'queue' })
    expect(work.get('old')!.left_s!).toBeGreaterThan(work.get('new')!.left_s!)
  })
  it('lets nobody wait behind newer ones for long', () => {
    const work = rallyWork(
      [
        rally('old', { queuedAt: ago(130) }),
        rally('middle', { queuedAt: ago(60) }),
        rally('new', { queuedAt: ago(5) }),
      ],
      true,
      now,
    )
    const left = (id: string) => work.get(id)!.left_s!
    expect(left('old')).toBeLessThan(left('new'))
    expect(left('new')).toBeLessThan(left('middle'))
  })
  it('never says that it is over before it is', () => {
    const late = rallyWork([rally('late', { startedAt: ago(500) })], true, now)
    expect(late.get('late')!.left_s).toBe(3)
  })
  it('waits with the point for the next rally instead of asking', () => {
    const running = rally('b', { startedAt: ago(42) })
    expect(rallyWork([rally('a', done), running], true, now).get('a')).toEqual({
      step: 'winner',
      left_s: 42,
      total_s: null,
    })
    // The last one waits for a serve that is still to come, as long as the match runs.
    expect(rallyWork([rally('a', done)], true, now).get('a')?.step).toBe('winner')
    expect(rallyWork([rally('a', done)], false, now).get('a')).toBeUndefined()
    // Everything is there and nobody can tell: now a person may be asked.
    expect(rallyWork([rally('a', done), rally('b', done)], true, now).get('a')).toBeUndefined()
    expect(
      rallyWork([rally('a', done), rally('b', { analysedAt: ago(4) })], true, now).get('a')?.step,
    ).toBe('winner')
    expect(rallyWork([rally('a', { ...done, settled: true }), running], true, now).get('a')).toBe(
      undefined,
    )
  })
})
