import * as T from 'three'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { type MotionFrame, type MotionPerson } from '~/utils/replay/motionLayers'
import { COUNT, SIDES } from './bones'
import * as figure from './figure'
import { alignedPose } from './refine'
import { createAthlete } from './rig'
import { callPeople } from './people/cast'
import { squad } from './squad'

const first = { trackId: 18, x: -3, y: 2, color: '#009d77', active: true }
const second = { trackId: 22, x: 4, y: -1, color: '#eeeeee' }
const actors = (group: T.Group) => {
  const meshes: T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial>[] = []
  group.traverseVisible(item => {
    if (item instanceof T.SkinnedMesh) meshes.push(item)
  })
  return meshes
}
// Without the files of the people the figures made here play.
beforeAll(async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
  await callPeople()
  vi.unstubAllGlobals()
})
afterEach(() => vi.restoreAllMocks())

it('uses the same skinned model and pose as the close-up, translated only by the court track', () => {
  const person: MotionPerson = {
    id: first.trackId,
    sourceId: 1,
    box: [0, 0, 120, 200],
    uv: [],
    xyz: [
      [10, 5.1, 1.7],
      [10.03, 5.1, 1.74],
      [9.97, 5.1, 1.74],
      [10.07, 5, 1.7],
      [9.93, 5, 1.7],
      [10.17, 5, 1.5],
      [9.83, 5, 1.5],
      [10.18, 5, 1.8],
      [9.6, 5.1, 1.4],
      [10.18, 5, 2.07],
      [9.48, 5.3, 1.3],
      [10.1, 5, 1],
      [9.9, 5, 1],
      [10.13, 5, 0.53],
      [9.87, 5, 0.53],
      [10.15, 5, 0.08],
      [9.85, 5, 0.08],
    ],
    foot: null,
    ground: [10, 5, 0],
    height: 0,
    airborne: false,
    action: '',
    body: '',
    detail: '',
    skill: '',
    prob: 1,
  }
  const frames: MotionFrame[] = [{ people: [person], ball: null, group: null, phase: null }]
  const team = squad()
  team.draw([first, second], frames, 0, [])
  team.group.updateMatrixWorld(true)
  const mesh = actors(team.group)[0]!
  const original = createAthlete(first.color)
  const pose = alignedPose(frames, 0, person, undefined)
  original.pose(pose.xyz!, pose.ground!)
  original.group.position.set(6, 0, 2.5)
  original.group.updateMatrixWorld(true)
  expect(mesh.parent!.position.toArray()).toEqual([6, 0, 2.5])
  expect(mesh.skeleton.bones).toHaveLength(COUNT)
  mesh.skeleton.bones.forEach((b, i) =>
    expect(b.matrixWorld.equals(original.mesh.skeleton.bones[i]!.matrixWorld)).toBe(true),
  )
  expect(mesh.material.customProgramCacheKey()).toBe(original.mesh.material.customProgramCacheKey())
  for (const key of ['position', 'normal', 'color', 'stuff', 'uv', 'skinIndex', 'skinWeight']) {
    const attr = mesh.geometry.getAttribute(key)
    const expected = original.mesh.geometry.getAttribute(key)
    expect(attr.count).toEqual(expected.count)
    expect(attr.array.every((v, i) => v === expected.array[i])).toBe(true)
  }
})

it('shares geometry and shirts, keeps players independent and faces the net without pose data', () => {
  const team = squad()
  const third = { ...first, trackId: 37, x: -1, active: false }
  team.draw([first, second, third], [], 0, [])
  team.group.updateMatrixWorld(true)
  const [a, b, c] = actors(team.group)
  expect(a!.geometry).toBe(c!.geometry)
  expect(a!.geometry.getAttribute('position')).toBe(b!.geometry.getAttribute('position'))
  expect(a!.geometry.getAttribute('color')).not.toBe(b!.geometry.getAttribute('color'))
  expect(a!.skeleton).not.toBe(c!.skeleton)
  const hand = SIDES[0].hand
  expect(a!.skeleton.bones[hand]!.matrixWorld.elements[12]).toBeGreaterThan(6)
  expect(b!.skeleton.bones[hand]!.matrixWorld.elements[12]).toBeLessThan(13)
  const shadow = team.group.children.find(
    node => node instanceof T.InstancedMesh,
  ) as T.InstancedMesh
  const ring = team.group.children.find(
    node => node instanceof T.Mesh && node.geometry instanceof T.RingGeometry,
  )!
  expect(shadow.count).toBe(3)
  expect(ring.position.toArray()).toEqual([6, 0.019, 2.5])
  team.draw([first, second], [], 1, [], first.trackId)
  expect(actors(team.group)).toHaveLength(1)
  expect(actors(team.group)[0]).toBe(a)
  expect(ring.visible).toBe(false)
  expect(shadow.count).toBe(1)
  team.draw([], [], 2, [])
  expect(actors(team.group)).toHaveLength(0)
})

it('reuses a real jersey print, never a track number, and clears it when a slot changes hands', () => {
  const print = vi
    .spyOn(figure, 'print')
    .mockImplementation(() => new T.CanvasTexture(document.createElement('canvas')))
  const team = squad()
  team.draw([first, { ...second, jersey: '8' }], [], 0, [
    { frame: 2, trackId: first.trackId, person: { jersey: '8' } },
  ])
  const [a, b] = actors(team.group)
  expect(print).toHaveBeenCalledExactlyOnceWith(8)
  expect(a!.material.map).toBe(b!.material.map)
  expect(a!.material.map).toBeInstanceOf(T.Texture)
  team.draw([second], [], 1, [])
  expect(actors(team.group)[0]!.material.map).toBeNull()
})
