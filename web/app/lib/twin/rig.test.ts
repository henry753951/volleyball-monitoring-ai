import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createAthlete } from './rig'
import { COUNT, SIDES } from './bones'

const ground = [10, 5, 0]
const joints = [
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
]
describe('motion replay rig', () => {
  it('follows a raised left wrist and keeps all weights and joints finite', () => {
    const actor = createAthlete('#07ae81')
    actor.pose(joints, ground)
    actor.group.updateMatrixWorld(true)
    const bones = actor.mesh.skeleton.bones
    expect(bones).toHaveLength(COUNT)
    expect(bones[SIDES[0].hand]!.getWorldPosition(new Vector3()).y).toBeCloseTo(2.07, 2)
    expect(bones[SIDES[1].hand]!.getWorldPosition(new Vector3()).x).toBeLessThan(0)
    for (const b of bones) expect(b.matrixWorld.elements.every(Number.isFinite)).toBe(true)
    const geom = actor.mesh.geometry
    const v = new Vector3()
    for (let i = 0; i < geom.getAttribute('position').count; i++) {
      actor.mesh.getVertexPosition(i, v)
      if (!Number.isFinite(v.lengthSq()) || v.lengthSq() > 10) throw Error('invalid vertex ' + i)
    }
  })
  it('changes the shirt only and never writes into the recorded joints', () => {
    const actor = createAthlete('#07ae81')
    const colors = actor.mesh.geometry.getAttribute('color')
    const old = Array.from(colors.array)
    const before = JSON.stringify(joints)
    actor.pose(joints, ground)
    actor.kit('#f2f2f2')
    const changes = old.filter((v, i) => v !== colors.array[i])
    expect(changes.length).toBeGreaterThan(0)
    expect(changes.length).toBeLessThan(old.length / 2)
    expect(JSON.stringify(joints)).toBe(before)
  })
})
