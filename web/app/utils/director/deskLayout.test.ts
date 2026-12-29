import { expect, it } from 'vitest'
import { scenarioNamesOnly, SHELF_MIN, shelfLimit, shelfUsual } from './deskLayout'

it('stops the handle before the column with the preview is squeezed', () => {
  const [width, height] = [1500, 780]
  const limit = shelfLimit(width, height)
  expect(limit).toBeGreaterThan(shelfUsual(width, height))
  expect(limit).toBeLessThan(height * 0.4)
  // The last part of the way costs the small pictures of the scenarios, not the layout.
  expect(scenarioNamesOnly(width, height, shelfUsual(width, height))).toBe(false)
  expect(scenarioNamesOnly(width, height, limit)).toBe(true)
})

it('keeps a usable strip on a low window', () => {
  expect(shelfLimit(1280, 560)).toBe(SHELF_MIN)
  expect(shelfUsual(1280, 560)).toBe(SHELF_MIN)
})
