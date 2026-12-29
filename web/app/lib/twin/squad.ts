import * as T from 'three'
import { alignedPose, type Contact } from './refine'
import { createPlayers } from './players'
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

// In the absence of COCO data, face the net with knees bent and arms forward.
// Both sides use the same handedness as the recorded rig.
function ready(dir: number) {
  const joints = [[0.24 * dir, 0, 1.65]]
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

export function squad() {
  const group = new T.Group()
  const shade = createShadows(32)
  const flag = new T.Mesh(
    new T.RingGeometry(0.44, 0.51, 32),
    new T.MeshBasicMaterial({ color: 0xeaff67, side: T.DoubleSide }),
  )
  flag.rotation.x = -Math.PI / 2
  group.add(shade.mesh, flag)
  const actors = createPlayers()
  const position = new T.Vector3()
  group.add(actors.group)

  function draw(
    players: readonly Player[],
    frames: MotionFrame[],
    at: number,
    hits: readonly Touch[],
    except?: number,
  ) {
    flag.visible = false
    shade.reset()
    if (!actors.start(frames)) return null
    const people = frames[at]?.people
    let marked: readonly T.SkinnedMesh[] | null = null
    for (const p of players) {
      if (p.trackId === except) continue
      const hit =
        p.trackId == null
          ? undefined
          : hits.find(t => t.trackId === p.trackId && Math.abs(t.frame - at) < 25)
      const jersey =
        p.trackId == null
          ? undefined
          : (p.jersey ??
            hits.find(t => t.trackId === p.trackId && t.person?.jersey)?.person?.jersey)
      // Only the authoritative court track translates the player. The pose
      // contributes offsets relative to its own ground point, just as in close-up.
      const x = p.x + 9,
        z = 4.5 - p.y
      position.set(x, 0, z)
      const raw = p.observed ?? people?.find(q => q.id === p.trackId)
      const pose =
        p.sampled ??
        (raw?.xyz && raw.xyz.length >= 17 && raw.ground ? alignedPose(frames, at, raw, hit) : null)
      const measured = !!(pose?.xyz && pose.ground)
      const joints = measured ? pose!.xyz! : x < 9 ? left : right
      const ground = measured ? pose!.ground! : origin
      const meshes = actors.put({
        position,
        color: p.color,
        jersey,
        who: p.trackId,
        joints,
        ground,
      })
      if (p.marked) marked = meshes
      shade.add(position, pose?.xyz, pose?.ground)
      if (p.active) {
        flag.visible = true
        flag.position.set(x, 0.019, z)
      }
    }
    actors.end()
    return marked
  }
  return {
    group,
    draw,
    /** Nobody is dressed yet: the hall should not be shown. */
    get waiting() {
      return actors.waiting
    },
  }
}
