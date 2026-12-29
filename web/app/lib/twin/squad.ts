import * as T from 'three'
import { alignedPose, type Contact } from './refine'
import { createAthlete } from './rig'
import { print } from './figure'
import { fabric } from './finish'
import { createShadows } from './shadow'
import type { MotionFrame, MotionPerson } from '~/utils/replay/motionLayers'

export interface Player {
  x: number
  y: number
  color: string
  active?: boolean
  trackId: number | null
  observed?: MotionPerson
  sampled?: MotionPerson
  jersey?: string | null
  /** `draw` gives back the figure of this one. */
  marked?: boolean
}

type Touch = Contact & { person?: { jersey: string | null } | null }
type Athlete = ReturnType<typeof createAthlete>

// In the absence of COCO data, face the net with knees bent and arms forward.
// Both sides use the same handedness as the recorded rig.
function ready(dir: number) {
  const joints = [[0.24, 0, 1.65]]
  for (const [forward, across, height] of [
    [0.22, 0.036, 1.69],
    [0.15, 0.074, 1.65],
    [0.11, 0.19, 1.44],
    [0.13, 0.25, 1.15],
    [0.36, 0.2, 1.02],
    [0, 0.105, 0.93],
    [0.14, 0.17, 0.51],
    [0, 0.22, 0.09],
  ] as const) {
    for (const sign of [-1, 1]) {
      const stagger = height === 0.09 ? sign * 0.11 : 0
      joints.push([(forward + stagger) * dir, across * sign * dir, height])
    }
  }
  return joints
}
const left = ready(1)
const right = ready(-1)
const origin = [0, 0, 0]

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
  return { group, mesh, pose }
}

/** A little of a difference between two players, always the same for one number. */
function look(number: number) {
  const share = (step: number) => (number * step) % 1
  return {
    skin: new T.Color().setScalar(0.92 + 0.22 * share(0.618)),
    hair: new T.Color(1, 0.94, 0.88).multiplyScalar(0.8 + 1.1 * share(0.382)),
  }
}

export function squad() {
  const group = new T.Group()
  const shade = createShadows(32)
  const flag = new T.Mesh(
    new T.RingGeometry(0.44, 0.51, 32),
    new T.MeshBasicMaterial({ color: 0xeaff67, side: T.DoubleSide }),
  )
  flag.rotation.x = -Math.PI / 2
  group.add(shade.mesh, flag)
  const playersOnCourt: ReturnType<typeof teammate>[] = []
  const uniforms = new Map<string, T.BufferGeometry>()
  const prints = new Map<number, T.Texture>()
  const numbers = new Map<string, T.MeshStandardMaterial>()
  const tint = new T.Color()
  let rig: Athlete | undefined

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

  function draw(
    players: readonly Player[],
    frames: MotionFrame[],
    at: number,
    hits: readonly Touch[],
    except?: number,
  ) {
    flag.visible = false
    shade.reset()
    const people = frames[at]?.people
    let count = 0
    let marked: T.SkinnedMesh | null = null
    for (const p of players) {
      if (p.trackId === except) continue
      rig ??= createAthlete('#009d77')
      let figure = playersOnCourt[count++]
      if (!figure) {
        figure = teammate(rig)
        playersOnCourt.push(figure)
        group.add(figure.group)
      }
      const hit =
        p.trackId == null
          ? undefined
          : hits.find(t => t.trackId === p.trackId && Math.abs(t.frame - at) < 25)
      const number =
        p.trackId == null
          ? undefined
          : (p.jersey ??
            hits.find(t => t.trackId === p.trackId && t.person?.jersey)?.person?.jersey)
      const { geometry, material } = outfit(rig, p.color, number)
      figure.mesh.geometry = geometry
      figure.mesh.material = material
      figure.group.visible = true
      if (p.marked) marked = figure.mesh
      const x = p.x + 9,
        z = 4.5 - p.y
      // Only the authoritative court track translates the player. The pose
      // contributes offsets relative to its own ground point, just as in close-up.
      figure.group.position.set(x, 0, z)
      const raw = p.observed ?? people?.find(q => q.id === p.trackId)
      const pose =
        p.sampled ??
        (raw?.xyz && raw.xyz.length >= 17 && raw.ground ? alignedPose(frames, at, raw, hit) : null)
      if (pose?.xyz && pose.ground) figure.pose(pose.xyz, pose.ground)
      else figure.pose(x < 9 ? left : right, origin)

      shade.add(figure.group.position, pose?.xyz, pose?.ground)
      if (p.active) {
        flag.visible = true
        flag.position.set(x, 0.019, z)
      }
    }
    for (let i = count; i < playersOnCourt.length; i++) playersOnCourt[i]!.group.visible = false
    return marked
  }
  return { group, draw }
}
