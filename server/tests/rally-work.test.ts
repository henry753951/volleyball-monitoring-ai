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
  guessed: false,
  setNumber: 1,
  notPlayed: false,
  ...more,
})
const done = { analysedAt: ago(300) }

describe('how far a rally is', () => {
  it('names the step and counts what has to be done before', () => {
    const work = rallyWork(
      [rally('old'), rally('running', { startedAt: ago(7) }), rally('new', { clipReady: false })],
      { live: true, now },
    )
    expect(work.get('running')).toEqual({ step: 'analysis', left_s: 20, total_s: 35 })
    // The newest goes first.
    expect(work.get('new')).toMatchObject({ step: 'clip', left_s: 45 })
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
      { live: true, now },
    )
    const left = (id: string) => work.get(id)!.left_s!
    expect(left('old')).toBeLessThan(left('new'))
    expect(left('new')).toBeLessThan(left('middle'))
  })
  it('never says that it is over before it is', () => {
    const late = rallyWork([rally('late', { startedAt: ago(500) })], { live: true, now })
    expect(late.get('late')!.left_s).toBe(3)
  })
  it('waits with the point for the next rally instead of asking', () => {
    const running = rally('b', { startedAt: ago(7) })
    expect(rallyWork([rally('a', done), running], { live: true, now }).get('a')).toEqual({
      step: 'winner',
      left_s: 32,
      total_s: null,
    })
    // The last one waits for a serve that is still to come, as long as the match runs.
    expect(rallyWork([rally('a', done)], { live: true, now }).get('a')?.step).toBe('serve')
    expect(rallyWork([rally('a', done)], { live: true, playing: true, now }).get('a')?.step).toBe(
      'winner',
    )
    expect(rallyWork([rally('a', done)], { live: false, now }).get('a')).toBeUndefined()
    // Everything is there and nobody can tell: the whole set is asked first, then a person.
    const both = [rally('a', done), rally('b', done)]
    expect(rallyWork(both, { live: true, now }).get('a')?.step).toBe('set')
    expect(rallyWork(both, { live: false, now }).get('a')).toBeUndefined()
    const after = [...both, rally('c', { ...done, setNumber: 2 })]
    expect(rallyWork(after, { live: true, now }).get('a')).toBeUndefined()
    expect(
      rallyWork([rally('a', done), rally('b', { analysedAt: ago(4) })], { live: true, now }).get(
        'a',
      )?.step,
    ).toBe('winner')
    expect(
      rallyWork([rally('a', { ...done, settled: true }), running], { live: true, now }).get('a'),
    ).toBe(undefined)
  })

  it('looks once more at a guess when the set is over', () => {
    const guess = rally('a', { ...done, settled: true, guessed: true })
    expect(rallyWork([guess, rally('b', done)], { live: true, now }).get('a')?.step).toBe('set')
    expect(rallyWork([guess, rally('b', done)], { live: false, now }).get('a')).toBeUndefined()
  })
})
