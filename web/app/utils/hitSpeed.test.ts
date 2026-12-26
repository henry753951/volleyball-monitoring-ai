import { describe, expect, it } from 'vitest'
import { flightKmh } from './hitSpeed'

describe('the speed of an attack', () => {
  it('comes from the way and the time', () => {
    // Nine metres and a bit in 0.4 seconds.
    expect(flightKmh({ x: -1, y: 0 }, { x: 8, y: 0, z: 0.7 }, 0.4)).toBe(83)
  })
  it('stays unknown for tips, for balls that did not cross and for impossible figures', () => {
    expect(flightKmh({ x: -1, y: 0 }, { x: 2, y: 0, z: 0.7 }, 0.4)).toBeNull()
    expect(flightKmh({ x: -8, y: 0 }, { x: -1, y: 0, z: 0.7 }, 0.4)).toBeNull()
    expect(flightKmh({ x: -1, y: 0 }, { x: 9, y: 0, z: 0 }, 0.21)).toBeNull()
    expect(flightKmh({ x: -1, y: 0 }, { x: 8, y: 0, z: 0.7 }, 1.2)).toBeNull()
  })
})
