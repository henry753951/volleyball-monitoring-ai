/** One person at rest: the shape of body and hair in three sizes, and where the joints are. */
import * as T from 'three'
import type { Album, Person, Point } from './album'

/** Everybody gets the size that the poses of the engine have; limbs are drawn out to fit. */
const TALL = 1.88

export interface Shape {
  /** From the finest to the coarsest. All of them share their points. */
  sizes: T.BufferGeometry[]
}
export interface Body {
  person: Person
  body: Shape
  hair: Shape
  joints: Point[]
  fingers: Point[][][]
}

/** Points at the same place but on two sides of a seam share their normal. */
function normals(position: Float32Array, index: Numbers, same: Numbers) {
  const sums = new Float32Array(position.length)
  const [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
  for (let i = 0; i < index.length; i += 3) {
    a.fromArray(position, 3 * index[i]!)
    b.fromArray(position, 3 * index[i + 1]!).sub(a)
    c.fromArray(position, 3 * index[i + 2]!).sub(a)
    b.cross(c)
    for (let k = 0; k < 3; k++) {
      const at = 3 * same[index[i + k]!]!
      sums[at]! += b.x
      sums[at + 1]! += b.y
      sums[at + 2]! += b.z
    }
  }
  const out = new Float32Array(position.length)
  for (let i = 0; i < same.length; i++)
    a.fromArray(sums, 3 * same[i]!)
      .normalize()
      .toArray(out, 3 * i)
  return out
}
type Numbers = ArrayLike<number>

/** What everybody with this body or this hair has in common goes to the graphics card once. */
function common({ data }: Album, name: string, uvUnit: number) {
  const list = (key: string) => data[`${name}.${key}`]
  const uv = Float32Array.from(list('uv')!, value => value / uvUnit)
  return {
    uv: new T.BufferAttribute(uv, 2),
    skinIndex: new T.BufferAttribute(list('bi')!, 4),
    skinWeight: new T.BufferAttribute(list('bw')!, 4, true),
    tag: list('lash') && new T.BufferAttribute(list('lash')!, 1),
    index: [list('lod0'), list('lod1'), list('lod2')].map(
      index => new T.BufferAttribute(index!, 1),
    ),
  }
}
type Common = ReturnType<typeof common>

export function tailor(album: Album) {
  const { data, table } = album
  const parts = new Map<string, Common>()
  const people = new Map<string, Body>()
  function shape(name: string, uvUnit: number, points: string, scale: number): Shape {
    let shared = parts.get(name)
    if (!shared) parts.set(name, (shared = common(album, name, uvUnit)))
    const position = Float32Array.from(data[points]!, value => value * 1e-4 * scale)
    const known = data[points.replace('.at', '.nor')]
    const normal =
      known && known !== data[points]
        ? new T.BufferAttribute(known, 3, true)
        : new T.BufferAttribute(normals(position, data[name + '.lod0']!, data[name + '.same']!), 3)
    const place = new T.BufferAttribute(position, 3)
    const sizes = shared.index.map(index => {
      const geometry = new T.BufferGeometry().setIndex(index)
      geometry.setAttribute('position', place)
      geometry.setAttribute('normal', normal)
      geometry.setAttribute('uv', shared.uv)
      geometry.setAttribute('skinIndex', shared.skinIndex)
      geometry.setAttribute('skinWeight', shared.skinWeight)
      if (shared.tag) geometry.setAttribute('tag', shared.tag)
      return geometry
    })
    return { sizes }
  }
  return (person: Person): Body => {
    const known = people.get(person.name)
    if (known) return known
    const scale = TALL / person.height
    const grown = (p: Point): Point => [p[0] * scale, p[1] * scale, p[2] * scale]
    const made = {
      person,
      body: shape(person.sex, 32 * table.unit, person.name + '.at', scale),
      hair: shape(person.hair, 65_535, person.name + '.hair', scale),
      joints: person.joints.map(grown),
      fingers: person.fingers.map(hand => hand.map(finger => finger.map(grown))),
    }
    people.set(person.name, made)
    return made
  }
}
