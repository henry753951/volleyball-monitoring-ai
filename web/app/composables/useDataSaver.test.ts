import { describe, expect, it } from 'vitest'
import { dataSaverActive, nextAutoSaver, useDataSaver, type AutoSaverState } from './useDataSaver'

const off: AutoSaverState = { active: false, goodSince: null }

describe('nextAutoSaver', () => {
  it('saves at once on a slow line', () => {
    expect(nextAutoSaver(off, { level: 'slow', downKbps: 5_000 }, 0).active).toBe(true)
    expect(nextAutoSaver(off, { level: 'bad', downKbps: null }, 0).active).toBe(true)
    expect(nextAutoSaver(off, { level: 'good', downKbps: null }, 0).active).toBe(false)
  })
  it('returns only after a good minute', () => {
    const fast = { level: 'good' as const, downKbps: 20_000 }
    let state = nextAutoSaver(off, { level: 'bad', downKbps: 900 }, 0)
    state = nextAutoSaver(state, fast, 1_000)
    state = nextAutoSaver(state, fast, 60_000)
    expect(state.active).toBe(true)
    // In between is not good enough: the minute starts again.
    state = nextAutoSaver(state, { level: 'slow', downKbps: 7_000 }, 60_500)
    state = nextAutoSaver(state, fast, 61_000)
    expect(nextAutoSaver(state, fast, 120_000).active).toBe(true)
    expect(nextAutoSaver(state, fast, 121_000).active).toBe(false)
  })
})

it('remembers what a person chose', () => {
  const saver = useDataSaver()
  expect(saver.mode.value).toBe('auto')
  saver.setMode('on')
  expect(dataSaverActive.value).toBe(true)
  expect(localStorage.getItem('vollyai-data-saver')).toBe('on')
  saver.setMode('off')
  expect(saver.active.value).toBe(false)
  saver.setMode('auto')
})
