import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { createSigns } from './signs'

// The test page has no 2D drawing surface; where the words stand can be told without.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => vi.restoreAllMocks())

const kits = {
  left: '#d8323f',
  right: '#1f63c8',
  signs: { left: { name: 'Japan', points: 12 }, right: { name: 'Germany', points: 9 } },
}

it('puts every team behind its own half and nothing before the camera', () => {
  const signs = createSigns()
  signs.write(kits)
  const [far, near, left, right] = signs.group.children
  expect(far!.children.map(item => Math.sign(item.position.x))).toEqual([-1, 1])
  expect(left!.position.x).toBeCloseTo(-7.12)
  expect(right!.position.x).toBeCloseTo(25.12)
  const camera = new T.PerspectiveCamera()
  const seen = (x: number, z: number) => {
    camera.position.set(x, 6, z)
    camera.lookAt(9, 1, 4.5)
    camera.updateMatrixWorld()
    signs.update(camera)
    return [far, near, left, right].map(wall => wall!.visible)
  }
  expect(seen(9, 30)).toEqual([true, false, false, false])
  expect(seen(-12, 4.5)).toEqual([false, false, false, true])
  expect(seen(24, 19.5)).toEqual([true, false, true, false])
})

it('stays empty without names, and is written anew only when something changed', () => {
  const signs = createSigns()
  signs.write({ left: '#fff', right: '#000' })
  expect(signs.group.children.every(wall => wall.children.length === 0)).toBe(true)
  signs.write(kits)
  const first = signs.group.children[0]!.children[0]
  signs.write({ ...kits })
  expect(signs.group.children[0]!.children[0]).toBe(first)
  signs.write({ ...kits, left: '#123456' })
  expect(signs.group.children[0]!.children[0]).not.toBe(first)
})

it('counts the point for whoever wins it', () => {
  const signs = createSigns()
  signs.write(kits)
  const camera = new T.PerspectiveCamera()
  camera.position.set(9, 6, 30)
  camera.lookAt(9, 1, 4.5)
  camera.updateMatrixWorld()
  const counted = (since: number | null) => {
    signs.shine(since === null ? null : { side: 'left', strength: 1, since, x: 9, z: 4 })
    signs.update(camera)
    // The far side: the name, then the figure before and after the point.
    return signs.group.children[0]!.children.map(block => block.children.at(-1)!.visible)
  }
  expect(counted(null)).toEqual([false, false])
  expect(counted(0.1)).toEqual([false, false])
  expect(counted(0.5)).toEqual([true, false])
  expect(counted(null)).toEqual([false, false])
})

it('shows a figure as a whole or not at all', () => {
  const signs = createSigns()
  signs.write(kits)
  const camera = new T.PerspectiveCamera()
  const seen = (up: number) => {
    camera.position.set(9, 4, 24)
    camera.lookAt(9, up, -6)
    camera.updateMatrixWorld()
    signs.update(camera)
    return signs.group.children[0]!.children.map(block => block.children.at(-2)!.visible)
  }
  expect(seen(5)).toEqual([true, true])
  expect(seen(-12)).toEqual([false, false])
})
