import { describe, expect, it } from 'vitest'
import { barParent } from './matchBar'

describe('way back in the match bar', () => {
  it('leads from a section to the list of matches', () => {
    expect(barParent({ path: '/matches/m/players', query: { player: '7' } })).toEqual({ path: '/' })
  })
  it('leads from a replay to the page it was opened from', () => {
    const parent = (query: Record<string, string>) =>
      barParent({ path: '/matches/m/replay/r', query })
    expect(parent({ from: 'live' })).toEqual({ path: '/matches/m/live' })
    expect(parent({ from: 'rallies', show: 'spike' })).toEqual({
      path: '/matches/m/rallies',
      query: { show: 'spike' },
    })
    expect(parent({})).toEqual({ path: '/matches/m/rallies' })
    expect(parent({ from: '//evil.example' })).toEqual({ path: '/matches/m/rallies' })
  })
})
