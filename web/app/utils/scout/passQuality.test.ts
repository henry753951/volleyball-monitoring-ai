import { expect, it } from 'vitest'
import { passKind } from './passQuality'

const at = (metres: number, side = 1) => ({
  quality: null,
  setPoint: { x: 0.5 + (side * metres) / 18, y: 0.4 },
})
it('tells the reception by how far from the net the ball was set, on either side', () => {
  expect([0.4, 1.4, 2, 2.9, 3.4, 6].map(metres => passKind(at(metres)))).toEqual([
    'good',
    'good',
    'fair',
    'fair',
    'poor',
    'poor',
  ])
  expect(passKind(at(2, -1))).toBe('fair')
  expect(passKind({ quality: null, setPoint: null })).toBeNull()
})
it('believes what somebody wrote down', () => {
  expect(passKind({ ...at(5), quality: '到位' })).toBe('good')
  expect(passKind({ ...at(0.5), quality: '失誤' })).toBeNull()
})
