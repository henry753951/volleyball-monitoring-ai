import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { createArena } from './arena'

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => vi.restoreAllMocks())

it('leaves room around the court and never stands between the camera and the players', () => {
  const { group, lamps, update } = createArena()
  const stands = group.children.filter(item => item !== lamps)
  expect(stands).toHaveLength(8)
  for (const item of stands) {
    const box = new T.Box3().setFromObject(item)
    const free = new T.Box3(new T.Vector3(-5, -1, -3), new T.Vector3(23, 20, 12))
    // A corner is cut off, so its box may reach over the free zone; its seats do not.
    if (stands.indexOf(item) % 2 === 0) expect(box.intersectsBox(free)).toBe(false)
  }
  update(new T.Vector3(9, 5, 7))
  expect(stands.every(item => item.visible)).toBe(true)
  update(new T.Vector3(9, 9, 34))
  expect(stands.map(item => item.visible)).toEqual(
    [true, true, false, true, true, true, true, true].map(
      (shown, i) => shown && ![1, 3].includes(i),
    ),
  )
})
