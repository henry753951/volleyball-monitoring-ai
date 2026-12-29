import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { directorReturnPath, sceneLabel } from './directorScenes'

describe('directorReturnPath', () => {
  it('goes back to a page of the same match, with its state', () => {
    expect(directorReturnPath('m1', '/matches/m1/players?set=2')).toBe('/matches/m1/players?set=2')
    expect(directorReturnPath('m1', '/')).toBe('/')
    expect(directorReturnPath('m1', '/control')).toBe('/control')
  })
  it.each([
    undefined,
    ['/matches/m1/live'],
    'https://example.com/matches/m1/live',
    '//example.com/matches/m1/live',
    '/\\example.com/matches/m1/live',
    '/matches/m2/live',
    '/matches/m1/../m2/live',
    '/matches/m10/live',
  ])('never follows %s', from => {
    expect(directorReturnPath('m1', from)).toBe('/matches/m1/live')
  })
})

describe('sceneLabel', () => {
  const match = { teams: [{ id: 'h', name: 'Iran' }], rallies: [] } as never
  const analytics = {
    players: [{ roster_entry_id: 'p', team_id: 'h', jersey_number: '19', name: 'Amir' }],
    action_events: [],
  } as never
  const label = (rosterEntryId: string | null, show: 'all' | 'serve') =>
    sceneLabel(
      { kind: 'routes', side: 'home', rosterEntryId, show },
      match as CoachMatchState['match'],
      analytics as CoachMatchAnalytics,
    )
  it('says whose ball routes they are', () => {
    expect(label('p', 'all')).toBe('19 號 球路 · Amir')
    expect(label('p', 'serve')).toBe('19 號 發球 · Amir')
    expect(label(null, 'all')).toBe('Iran 全部球路')
  })
})
