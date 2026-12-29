/** One person on court: body and hair that move with the same bones. */
import * as T from 'three'
import { createStance } from './stance'
import type { Body } from './body'

export interface Look {
  body: Body
  matter: { body: T.MeshStandardMaterial; hair: T.MeshStandardMaterial }
}

/** The bones are worked out in `stance`; three only has to hand them to the graphics card. */
class Bones extends T.Skeleton {
  constructor(count: number) {
    super([])
    const side = Math.ceil(Math.sqrt(count * 4) / 4) * 4
    this.boneMatrices = new Float32Array(side * side * 4)
    this.boneTexture = new T.DataTexture(this.boneMatrices, side, side, T.RGBAFormat, T.FloatType)
    this.boneTexture.needsUpdate = true
  }
  override update() {}
}

export function createActor(boneNames: string[]) {
  const group = new T.Group()
  group.rotation.x = -Math.PI / 2
  const bones = new Bones(boneNames.length)
  const blank = new T.BufferGeometry()
  const part = (name: string) => {
    const mesh: T.SkinnedMesh = new T.SkinnedMesh(blank)
    mesh.name = name
    mesh.bindMode = T.DetachedBindMode
    mesh.bind(bones, new T.Matrix4())
    // A fixed bound covers a jump and a dive. Nobody has to go through all points for it.
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0, 1.4), 2.6)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
  const [body, hair] = [part('body'), part('hair')]
  const meshes = [body, hair]
  const stances = new Map<Body, ReturnType<typeof createStance>>()
  let look: Look | undefined
  let last: readonly number[][] | undefined

  /** `size` 0 is the finest shape. */
  function wear(next: Look, size: number) {
    body.geometry = next.body.body.sizes[size]!
    hair.geometry = next.body.hair.sizes[size]!
    body.material = next.matter.body
    hair.material = next.matter.hair
    if (look?.body !== next.body) last = undefined
    look = next
  }
  function pose(joints: readonly number[][], ground: readonly number[]) {
    if (!look || last === joints) return
    last = joints
    let stance = stances.get(look.body)
    if (!stance) {
      stance = createStance(look.body.joints, look.body.fingers, boneNames)
      stances.set(look.body, stance)
    }
    stance(bones.boneMatrices!, joints, ground)
    bones.boneTexture!.needsUpdate = true
  }
  return { group, meshes, wear, pose }
}
/** A look for one picture in a renderer of its own, which leaves nothing on the shared one. */
export function lend({ body, matter }: Look) {
  const geometry = (shared: T.BufferGeometry) => {
    const own = new T.BufferGeometry().setIndex(shared.index)
    for (const [name, attribute] of Object.entries(shared.attributes))
      own.setAttribute(name, attribute)
    return own
  }
  const material = (shared: T.MeshStandardMaterial) => {
    const own = shared.clone()
    own.onBeforeCompile = shared.onBeforeCompile
    own.customProgramCacheKey = shared.customProgramCacheKey
    own.map = shared.map?.clone() ?? null
    own.normalMap = shared.normalMap?.clone() ?? null
    return own
  }
  const look: Look = {
    body: {
      ...body,
      body: { sizes: body.body.sizes.slice(0, 1).map(geometry) },
      hair: { sizes: body.hair.sizes.slice(0, 1).map(geometry) },
    },
    matter: { body: material(matter.body), hair: material(matter.hair) },
  }
  function free() {
    for (const { sizes } of [look.body.body, look.body.hair]) sizes[0]!.dispose()
    for (const own of [look.matter.body, look.matter.hair]) {
      own.map?.dispose()
      own.normalMap?.dispose()
      own.dispose()
    }
  }
  return { look, free }
}
export type Actor = ReturnType<typeof createActor>
