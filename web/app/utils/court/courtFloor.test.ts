import { describe, expect, it } from 'vitest'
import { courtFloorPoint, courtFloorViewBox } from './courtFloor'

describe('courtFloor', () => {
  it('keeps positions outside the court', () => {
    expect(courtFloorPoint({ x: -0.1, y: 1.1 }, 'horizontal')).toMatchObject({ x: -180 })
    expect(courtFloorPoint({ x: 0, y: 1.1 }, 'horizontal').y).toBeCloseTo(990)
    expect(courtFloorPoint({ x: 1.1, y: -0.1 }, 'upright').x).toBeCloseTo(-90)
    expect(courtFloorPoint({ x: 1.1, y: -0.1 }, 'upright').y).toBeCloseTo(-180)
  })

  it('turns the court without mirroring it', () => {
    // Left team at the bottom; its far sideline becomes the left side.
    expect(courtFloorPoint({ x: 0, y: 0 }, 'upright')).toEqual({ x: 0, y: 1800 })
    expect(courtFloorPoint({ x: 1, y: 0 }, 'upright')).toEqual({ x: 0, y: 0 })
    expect(courtFloorPoint({ x: 0, y: 1 }, 'upright')).toEqual({ x: 900, y: 1800 })
  })

  it('leaves the same room outside in both directions', () => {
    const flat = courtFloorViewBox('horizontal')
    const upright = courtFloorViewBox('upright')
    expect([flat.width, flat.height]).toEqual([upright.height, upright.width])
  })
})
