import { expect, it } from 'vitest'
import { nameBehindNumber } from './player-name.js'

it('repeats no number behind the number', () => {
  const name = (displayNameSnapshot: string | null, player: { name: string } | null = null) =>
    nameBehindNumber({ jerseyNumber: '8', displayNameSnapshot, player })
  expect(name('王小明')).toBe('王小明')
  expect(name(null, { name: '王小明' })).toBe('王小明')
  expect(name('8 號')).toBe('號')
  expect(name(null)).toBe('號')
  expect(name('18 號')).toBe('18 號')
})
