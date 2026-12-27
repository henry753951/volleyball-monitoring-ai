import { expect, it } from 'vitest'
import { impactTitle } from './halo'

it('only titles a programme freeze with a known action and uses one Chinese word', () => {
  const hit = { group: 'attack', label: '殺球' }
  expect(impactTitle(false, hit, 0.4)).toBeUndefined()
  expect(impactTitle(undefined, hit, 0.4)).toBeUndefined()
  expect(impactTitle(true, hit)).toBeUndefined()
  expect(impactTitle(true, { group: 'other' }, 0.4)).toBeUndefined()
  expect(impactTitle(true, hit, 0.4)).toMatchObject({ word: '扣球', strength: 1 })
  expect(impactTitle(true, { group: 'block' }, 0.4)?.word).toBe('攔網')
  expect(impactTitle(true, { label: '發球' }, 0.4)?.word).toBe('發球')
})

it('fades in once and clears the lettering before the orbit ends', () => {
  const strength = (at: number) => impactTitle(true, { group: 'attack' }, at)!.strength
  expect(strength(0)).toBe(0)
  expect(strength(0.27)).toBeGreaterThan(0)
  expect(strength(0.27)).toBeLessThan(1)
  expect(strength(0.4)).toBe(1)
  expect(strength(0.6)).toBeLessThan(1)
  expect(strength(0.6)).toBeGreaterThan(0)
  expect(strength(0.75)).toBe(0)
  expect(strength(1)).toBe(0)
})

it('eases the word into place, holds, then drifts out in the same direction', () => {
  const x = (at: number) => impactTitle(true, { group: 'serve' }, at)!.shift
  expect(x(0.19)).toBeLessThan(x(0.29))
  expect(x(0.38)).toBe(x(0.48))
  expect(x(0.48)).toBeLessThan(x(0.63))
  expect(x(0.73) - x(0.15)).toBeLessThan(0.06)
})
