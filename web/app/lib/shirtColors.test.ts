import { describe, expect, it } from 'vitest'
import { commonShirt, inkOn, kitsFrom, medianColor, screenColor } from './shirtColors'

const near = (r: number, g: number, b: number) =>
  [0, 6, -7, 4].map(by => [r + by, g + by, b + by] as const)

describe('colours from the shirts', () => {
  it('takes the shirt of the team and not that of the libero', () => {
    const [r, g, b] = commonShirt([...near(20, 110, 60), [230, 200, 30]])!
    expect(g).toBeGreaterThan(r + 50)
    expect(g).toBeGreaterThan(b)
    expect(commonShirt([[1, 2, 3]])).toBeNull()
  })
  it('keeps the kind of colour but makes it clear on a dark screen', () => {
    const green = screenColor([15, 80, 45])
    expect(Number.parseInt(green.slice(3, 5), 16)).toBeGreaterThan(150)
    expect(screenColor([210, 212, 215])).toBe('#eef1f5')
  })
  it('gives no colours when both teams look alike', () => {
    expect(kitsFrom(near(20, 110, 60), near(200, 205, 210))).not.toBeNull()
    expect(kitsFrom(near(20, 110, 60), near(25, 115, 70))).toBeNull()
  })
  it('reads the middle of a patch and writes in a colour that can be read', () => {
    expect(
      medianColor(new Uint8ClampedArray([1, 2, 3, 255, 9, 9, 9, 255, 90, 90, 90, 255])),
    ).toEqual([9, 9, 9])
    expect([inkOn('#eef1f5'), inkOn('#1f7a3c')]).toEqual(['#0b0d10', '#ffffff'])
  })
})
