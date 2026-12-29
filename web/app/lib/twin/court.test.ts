import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { NET_BOTTOM, NET_TOP } from '../court/courtCamera'
import { createCourt } from './court'

beforeEach(() => {
  // jsdom has no 2D drawing surface. Geometry and occlusion also work without a floor texture.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => vi.restoreAllMocks())

function setup() {
  const { group, update } = createCourt()
  const camera = new T.PerspectiveCamera(36, 16 / 9, 0.1, 80)
  const at = (x: number, z: number, targetX = 9, targetZ = 4.5) => {
    camera.position.set(x, 2.6, z)
    camera.lookAt(targetX, 1.3, targetZ)
    update(targetX, targetZ, camera)
  }
  const part = (name: string) =>
    group.getObjectByName(name) as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  return { group, at, part }
}

it('uses the match coordinates and the competition net height', () => {
  const { part } = setup()
  const floor = new T.Box3().setFromObject(part('parquet'))
  expect(floor.getCenter(new T.Vector3()).toArray()).toEqual([9, 0, 4.5])
  const net = new T.Box3().setFromObject(part('mesh'))
  expect(net.min.x).toBe(9)
  expect(net.max.x).toBe(9)
  expect(net.min.z).toBeLessThan(0)
  expect(net.max.z).toBeGreaterThan(9)
  expect(net.min.y).toBeCloseTo(NET_BOTTOM)
  expect(net.max.y).toBeCloseTo(NET_TOP + 0.018)
  expect(new T.Box3().setFromObject(part('tape')).max.y).toBeCloseTo(NET_TOP + 0.82)
})

it('fades only obstructions in the foreground and restores the net in the wide shot', () => {
  const { part, at } = setup()
  at(9, 11)
  expect(part('near-post').material.opacity).toBeLessThan(0.15)
  expect(part('far-post').material.opacity).toBe(1)
  at(9, -3)
  expect(part('far-post').material.opacity).toBeLessThan(0.15)
  expect(part('near-post').material.opacity).toBe(1)
  at(4, 4.5, 11)
  expect(part('tape').material.opacity).toBeLessThan(0.15)
  expect(part('mesh').material.opacity).toBeLessThan(0.1)
  at(14, 4.5, 11)
  expect(part('tape').material.opacity).toBe(1)
  at(9, 25)
  expect(part('near-post').material.opacity).toBe(1)
  expect(part('tape').material.opacity).toBe(1)
})

it('reuses the same court geometry for an entire orbit', () => {
  const { group, at, part } = setup()
  const initial = group.children.slice()
  for (let degree = 0; degree < 360; degree += 5) {
    const angle = (degree * Math.PI) / 180
    at(8 + 7 * Math.sin(angle), 4.5 + 7 * Math.cos(angle), 8)
    for (const name of ['mesh', 'tape', 'near-post', 'far-post']) {
      const alpha = part(name).material.opacity
      expect(alpha).toBeGreaterThan(0)
      expect(alpha).toBeLessThanOrEqual(1)
    }
  }
  expect(group.children).toHaveLength(initial.length)
  initial.forEach((item, index) => expect(group.children[index]).toBe(item))
})
