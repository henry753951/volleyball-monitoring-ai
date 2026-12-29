import * as T from 'three'
import { expect, it } from 'vitest'
import { createActor } from './actor'

it('knows how far it reaches without bones that three could ask', () => {
  const { meshes } = createActor(['pelvis', 'head'])
  for (const mesh of meshes) {
    expect(mesh.boundingSphere?.radius).toBeGreaterThan(2)
    expect(mesh.bindMode).toBe(T.DetachedBindMode)
    expect(mesh.skeleton).toBe(meshes[0]!.skeleton)
    expect(mesh.skeleton.bones).toHaveLength(0)
    // Two bones of four texels each find room in the picture that carries them.
    expect(mesh.skeleton.boneMatrices!.length).toBeGreaterThanOrEqual(32)
    expect(() => mesh.skeleton.update()).not.toThrow()
  }
})
