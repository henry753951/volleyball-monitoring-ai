import { describe, expect, it } from 'vitest'
import { fitText, NARROWEST, WIDEST } from './stageText'

const widths = { narrow: 4, wide: 8 }

describe('fitText', () => {
  it('keeps the size and the wide letters while there is room', () => {
    expect(fitText(widths, 100, 900)).toEqual({ size: 100, stretch: WIDEST, width: 800 })
  })
  it('narrows the letters before it makes them smaller', () => {
    const fitted = fitText(widths, 100, 600)
    expect(fitted.size).toBe(100)
    expect(fitted.stretch).toBeGreaterThan(NARROWEST)
    expect(fitted.stretch).toBeLessThan(WIDEST)
    expect(fitted.width).toBeLessThanOrEqual(600)
  })
  it('shrinks only when the narrowest letters are too wide', () => {
    expect(fitText(widths, 100, 200)).toEqual({ size: 50, stretch: NARROWEST, width: 200 })
  })
})
