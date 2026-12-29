/** Figures made here from numbers. They stand in for the people while those are not there. */
import * as T from 'three'
import { createAthlete } from './rig'
import { print } from './figure'
import { fabric } from './finish'
import type { Crew, Role } from './players'

type Athlete = ReturnType<typeof createAthlete>

// Sculpt once. All figures share the index, positions, UVs and skinning weights.
// Changing a shirt only copies the vertex colours, once per team colour.
function uniform(rig: Athlete, color: string) {
  rig.kit(color)
  const source = rig.mesh.geometry
  const geometry = new T.BufferGeometry().setIndex(source.index)
  for (const [key, attribute] of Object.entries(source.attributes))
    geometry.setAttribute(key, key === 'color' ? attribute.clone() : attribute)
  return geometry
}

function teammate(rig: Athlete) {
  const group = new T.Group()
  group.quaternion.copy(rig.group.quaternion)
  const source = rig.mesh.skeleton
  const bones = source.bones.map(() => new T.Bone())
  const mesh = new T.SkinnedMesh(rig.mesh.geometry, rig.mesh.material)
  mesh.bind(new T.Skeleton(bones, source.boneInverses), rig.mesh.bindMatrix)
  // A fixed local bound covers a jump. Avoid CPU skinning every vertex for culling.
  mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0, 1.55), 2.35)
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh, ...bones)
  let last: number[][] | undefined
  function pose(joints: number[][], ground: number[]) {
    if (last === joints) return
    rig.pose(joints, ground)
    for (let i = 0; i < bones.length; i++) {
      bones[i]!.position.copy(source.bones[i]!.position)
      bones[i]!.quaternion.copy(source.bones[i]!.quaternion)
    }
    last = joints
  }
  return { group, mesh, meshes: [mesh], pose }
}

/** A little of a difference between two players, always the same for one number. */
function look(number: number) {
  const share = (step: number) => (number * step) % 1
  return {
    skin: new T.Color().setScalar(0.92 + 0.22 * share(0.618)),
    hair: new T.Color(1, 0.94, 0.88).multiplyScalar(0.8 + 1.1 * share(0.382)),
  }
}

export function puppets(): Crew {
  const group = new T.Group()
  const figures: ReturnType<typeof teammate>[] = []
  const uniforms = new Map<string, T.BufferGeometry>()
  const prints = new Map<number, T.Texture>()
  const numbers = new Map<string, T.MeshStandardMaterial>()
  const tint = new T.Color()
  let rig: Athlete | undefined
  let count = 0

  function outfit(model: Athlete, color: string, jersey?: string | null) {
    let geometry = uniforms.get(color)
    if (!geometry) {
      geometry = uniform(model, '#' + tint.set(color).getHexString())
      uniforms.set(color, geometry)
    }
    if (!jersey || !/^\d{1,2}$/.test(jersey)) return { geometry, material: model.mesh.material }
    const number = Number(jersey)
    const ink = tint.set(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? '#0b1729' : '#ffffff'
    const id = number + ink
    let material = numbers.get(id)
    if (!material) {
      const map = prints.get(number) ?? print(number)
      prints.set(number, map)
      material = fabric(map, new T.Color(ink), look(number))
      numbers.set(id, material)
    }
    return { geometry, material }
  }

  function put({ position, color, jersey, joints, ground }: Role) {
    rig ??= createAthlete('#009d77')
    let figure = figures[count++]
    if (!figure) {
      figure = teammate(rig)
      figures.push(figure)
      group.add(figure.group)
    }
    const { geometry, material } = outfit(rig, color, jersey)
    figure.mesh.geometry = geometry
    figure.mesh.material = material
    figure.group.visible = true
    figure.group.position.copy(position)
    figure.pose(joints, ground)
    return figure.meshes
  }
  function end() {
    for (let i = count; i < figures.length; i++) figures[i]!.group.visible = false
    count = 0
  }
  return { group, put, end }
}
