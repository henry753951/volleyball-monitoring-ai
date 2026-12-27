import * as T from 'three'
import { expect, it } from 'vitest'
import { createShadows } from './shadow'

const position = new T.Vector3(6, 0, 2.5)
const ground = [10, 5, 0]
function pose(left: number, right: number) {
  const joints: number[][] = []
  joints[15] = [10.2, 5.3, left]
  joints[16] = [9.8, 4.7, right]
  return joints
}

it('puts the shadows under the translated player and each contacting ankle', () => {
  const shadows = createShadows(1)
  const { mesh } = shadows
  shadows.reset()
  shadows.add(position, pose(0.08, 0.09), ground)
  expect(mesh.count).toBe(3)
  const matrix = new T.Matrix4()
  mesh.getMatrixAt(0, matrix)
  expect(matrix.elements[12]).toBe(6)
  expect(matrix.elements[14]).toBe(2.5)
  mesh.getMatrixAt(1, matrix)
  expect(matrix.elements[12]).toBeCloseTo(6.2)
  expect(matrix.elements[14]).toBeCloseTo(2.8)
  mesh.getMatrixAt(2, matrix)
  expect(matrix.elements[12]).toBeCloseTo(5.8)
  expect(matrix.elements[14]).toBeCloseTo(2.2)
  expect(position.toArray()).toEqual([6, 0, 2.5])
  shadows.dispose()
})

it('softens and broadens the body shadow in flight and removes each shoe independently', () => {
  const shadows = createShadows(1)
  const { mesh } = shadows
  const density = mesh.geometry.getAttribute('density')
  const matrix = new T.Matrix4()
  shadows.reset()
  shadows.add(position, pose(0.09, 0.6), ground)
  expect(mesh.count).toBe(2)
  mesh.getMatrixAt(0, matrix)
  const width = matrix.elements[0]
  const alpha = density.getX(0)
  const contact = density.getX(1)
  shadows.reset()
  shadows.add(position, pose(0.28, 0.6), ground)
  expect(mesh.count).toBe(2)
  expect(density.getX(1)).toBeLessThan(contact)
  shadows.reset()
  shadows.add(position, pose(0.6, 0.65), ground)
  expect(mesh.count).toBe(1)
  mesh.getMatrixAt(0, matrix)
  expect(matrix.elements[0]).toBeGreaterThan(width)
  expect(density.getX(0)).toBeLessThan(alpha)
  shadows.reset()
  expect(mesh.count).toBe(0)
  shadows.dispose()
})

it('uses a feathered alpha texture, with only a body shadow when joints are missing', () => {
  const shadows = createShadows(1)
  shadows.add(position)
  expect(shadows.mesh.count).toBe(1)
  const { data, width } = shadows.mesh.material.map!.image as { data: Uint8Array; width: number }
  const alphaAt = (x: number) => data[4 * ((width * width) / 2 + x) + 3]!
  expect(alphaAt(0)).toBe(0)
  expect(alphaAt(width / 4)).toBeGreaterThan(0)
  expect(alphaAt(width / 4)).toBeLessThan(alphaAt(width / 2))
  shadows.dispose()
})
