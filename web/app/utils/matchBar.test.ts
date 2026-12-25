import { describe, expect, it } from 'vitest'
import { barParent } from './matchBar'

describe('way back in the match bar', () => {
  it('leads from a section to the list of matches', () => {
    expect(barParent({ path: '/matches/m/players', query: { player: '7' } })).toEqual({ path: '/' })
  })
  it('leads from a replay to the page it was opened from', () => {
    const parent = (query: Record<string, string>) =>
      barParent({ path: '/matches/m/replay/r', query })
    const back = { path: '/matches/m/live', query: { rally: 'r' } }
    expect(parent({ from: 'live' })).toEqual(back)
    expect(parent({ from: 'live', show: 'spike' })).toEqual({
      ...back,
      query: { show: 'spike', rally: 'r' },
    })
    expect(parent({ from: 'players' })).toEqual({ path: '/matches/m/players' })
    expect(parent({})).toEqual(back)
    expect(parent({ from: '//evil.example' })).toEqual(back)
  })
})
