import { describe, expect, it } from 'vitest'
import { directorReturnPath } from './directorScenes'

describe('directorReturnPath', () => {
  it('goes back to a page of the same match, with its state', () => {
    expect(directorReturnPath('m1', '/matches/m1/players?set=2')).toBe('/matches/m1/players?set=2')
    expect(directorReturnPath('m1', '/')).toBe('/')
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
