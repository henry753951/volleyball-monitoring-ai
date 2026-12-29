// Adapted from henry753951/volley-sim2real, web/src/features/lab/court, revision eef23f6.
/** Closed round shapes, made of a few rings and tied to bones. */
import * as T from 'three'
import { STUFF, type Stuff } from './finish'
import type { Vec, XYZ } from './dress'

/** Up to four bones and their shares. The shares are evened out to 1. */
export type Follow = readonly (readonly [bone: number, share: number])[]
export type Ring = {
  /** Corners of the ring in the T-pose. All rings of one shape have the same number. */
  points: T.Vector3[]
  follow: Follow | ((corner: number) => Follow)
}
/** Colour of the face behind a corner, between this ring and the next. */
type Paint = T.Color | ((ring: number, corner: number) => T.Color)
type Place = (point: T.Vector3, ring: number, corner: number) => Vec

/** Corners of a flat ring round `centre`. `outline` is in shares of the two half widths. */
export function ring(
  centre: XYZ,
  [w, d]: Vec,
  follow: Ring['follow'],
  outline: readonly Vec[],
  /** The directions of width and depth. */
  [across, along]: readonly [XYZ, XYZ],
): Ring {
  const [a, b] = [new T.Vector3(...across), new T.Vector3(...along)]
  const points = outline.map(([u, v]) =>
    new T.Vector3(...centre).addScaledVector(a, u * w).addScaledVector(b, v * d),
  )
  return { points, follow }
}

/** A regular outline with a flat face towards each axis. */
export const round = (sides: number): Vec[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * (i + 0.5)) / sides
    const size = 1 / Math.cos(Math.PI / sides) ** 0.5
    return [Math.cos(angle) * size, Math.sin(angle) * size]
  })

/** The corner of the print that is always empty. */
const NOWHERE: Vec = [0, 0]

/** The faces of one shape, and how many corners a ring of it has. */
export type Part = { name: string; from: number; to: number; sides: number }

/** Corners and rings that are put between two given ones. */
const AROUND = 3
const ALONG = 3

/** The way from b to c, between a and d. It bends softly, but never past a point where the shape
 * turns back, such as a hem. */
function curve(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, t: number) {
  const way = c.clone().sub(b)
  const long = way.length()
  if (t === 0 || long < 1e-6) return b.clone()
  const slope = (before: T.Vector3, at: T.Vector3, after: T.Vector3) => {
    const [come, go] = [at.clone().sub(before), after.clone().sub(at)]
    if (come.dot(go) <= 0) return new T.Vector3()
    const limit = 1.6 * Math.min(come.length(), go.length())
    return come.add(go).multiplyScalar(0.5).clampLength(0, limit)
  }
  const [s, u] = [
    slope(a, b, c).clampLength(0, 1.6 * long),
    slope(b, c, d).clampLength(0, 1.6 * long),
  ]
  return b
    .clone()
    .addScaledVector(way, t * t * (3 - 2 * t))
    .addScaledVector(s, t * (1 - t) ** 2)
    .addScaledVector(u, -t * t * (1 - t))
}

function blend(a: Follow, b: Follow, t: number): Follow {
  if (t === 0) return a
  const shares = new Map<number, number>()
  for (const [follow, part] of [
    [a, 1 - t],
    [b, t],
  ] as const) {
    const sum = follow.reduce((s, [, w]) => s + w, 0)
    for (const [bone, w] of follow) shares.set(bone, (shares.get(bone) ?? 0) + (w / sum) * part)
  }
  return [...shares].sort((x, y) => y[1] - x[1]).slice(0, 4)
}

/** The same shape with more corners and rings. */
function finer(rings: Ring[]) {
  const sides = rings[0]!.points.length
  const follow = (ring: Ring, c: number) =>
    typeof ring.follow === 'function' ? ring.follow(c) : ring.follow
  const wide = rings.map(ring => {
    const points: T.Vector3[] = []
    const follows: Follow[] = []
    for (let c = 0; c < sides; c++)
      for (let k = 0; k < AROUND; k++) {
        const at = (i: number) => ring.points[(c + i + sides) % sides]!
        points.push(curve(at(-1), at(0), at(1), at(2), k / AROUND))
        follows.push(blend(follow(ring, c), follow(ring, (c + 1) % sides), k / AROUND))
      }
    return { points, follows }
  })
  const out: Ring[] = []
  for (let r = 0; r < wide.length; r++)
    for (let k = 0; k < (r + 1 < wide.length ? ALONG : 1); k++) {
      const at = (i: number) => wide[Math.min(wide.length - 1, Math.max(0, r + i))]!
      const follows = at(0).follows.map((f, c) => blend(f, at(1).follows[c]!, k / ALONG))
      out.push({
        points: at(0).points.map((p, c) =>
          curve(at(-1).points[c]!, p, at(1).points[c]!, at(2).points[c]!, k / ALONG),
        ),
        follow: c => follows[c]!,
      })
    }
  return out
}

/** Collects shapes into one geometry with bones, colours and a place in the number print. */
export function sculpture() {
  const position: number[] = []
  const color: number[] = []
  const stuffs: number[] = []
  const uv: number[] = []
  const bones: number[] = []
  const shares: number[] = []
  const index: number[] = []
  const parts: Part[] = []

  function corner(p: T.Vector3, follow: Follow, paint: T.Color, [u, v]: Vec, stuff: number) {
    stuffs.push(stuff)
    position.push(p.x, p.y, p.z)
    color.push(paint.r, paint.g, paint.b)
    uv.push(u, v)
    const sum = follow.reduce((s, [, w]) => s + w, 0)
    for (let k = 0; k < 4; k++) {
      bones.push(follow[k]?.[0] ?? 0)
      shares.push((follow[k]?.[1] ?? 0) / sum)
    }
    return position.length / 3 - 1
  }

  /** Joins the rings into one shape and closes it at both ends. */
  function loft(
    name: string,
    given: Ring[],
    paint: Paint,
    place?: Place,
    stuff: Stuff | ((ring: number) => Stuff) = 'skin',
  ) {
    const from = index.length
    const rings = finer(given)
    const tint = (r: number, c: number) =>
      paint instanceof T.Color ? paint : paint(Math.floor(r / ALONG), Math.floor(c / AROUND))
    const made = (r: number) =>
      STUFF[typeof stuff === 'function' ? stuff(Math.floor(r / ALONG)) : stuff]
    const sides = rings[0]!.points.length
    // Faces of one colour share their corners. A border of two colours stays sharp.
    const known: { ink: T.Color; uv: Vec; id: number }[][] = []
    const at = (r: number, c: number, ink: T.Color, band: number, face: number) => {
      const { points, follow } = rings[r]!
      const uv = place?.(points[c]!, Math.floor(band / ALONG), Math.floor(face / AROUND)) ?? NOWHERE
      const here = (known[r * sides + c] ??= [])
      const old = here.find(k => k.ink === ink && k.uv[0]! === uv[0]! && k.uv[1]! === uv[1]!)
      if (old) return old.id
      const id = corner(
        points[c]!,
        typeof follow === 'function' ? follow(c) : follow,
        ink,
        uv,
        made(Math.max(0, band)),
      )
      here.push({ ink, uv, id })
      return id
    }
    const faces: number[] = []
    for (let r = 0; r + 1 < rings.length; r++)
      for (let c = 0; c < sides; c++) {
        const ink = tint(r, c)
        const next = (c + 1) % sides
        const [a, b, e, f] = [
          [r, c],
          [r, next],
          [r + 1, next],
          [r + 1, c],
        ].map(([i, j]) => at(i!, j!, ink, r, c)) as [number, number, number, number]
        // The shorter diagonal keeps bent faces calm.
        const short =
          rings[r]!.points[c]!.distanceToSquared(rings[r + 1]!.points[next]!) <=
          rings[r]!.points[next]!.distanceToSquared(rings[r + 1]!.points[c]!)
        faces.push(...(short ? [a, b, e, a, e, f] : [a, b, f, b, e, f]))
      }
    for (const [r, band] of [
      [0, 0],
      [rings.length - 1, rings.length - 2],
    ] as const) {
      const ink = tint(band, 0)
      const cap = rings[r]!.points.map((_, c) => at(r, c, ink, -1, c))
      for (let c = 1; c + 1 < sides; c++)
        faces.push(...(r ? [cap[0]!, cap[c]!, cap[c + 1]!] : [cap[0]!, cap[c + 1]!, cap[c]!]))
    }
    // A mirrored limb runs the other way round. Its faces must look outwards as well.
    const [x, y, z] = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
    let volume = 0
    for (let i = 0; i < faces.length; i += 3) {
      ;[x, y, z].forEach((p, k) => p.fromArray(position, 3 * faces[i + k]!))
      volume += x.dot(y.cross(z))
    }
    for (let i = 0; i < faces.length; i += 3)
      index.push(
        ...(volume > 0
          ? [faces[i]!, faces[i + 1]!, faces[i + 2]!]
          : [faces[i]!, faces[i + 2]!, faces[i + 1]!]),
      )
    parts.push({ name, from, to: index.length, sides })
  }

  /** Corners at one place share their normal, also across a border of two colours. */
  function normals() {
    const sums = new Map<string, T.Vector3>()
    const key = (i: number) => [0, 1, 2].map(k => Math.round(position[3 * i + k]! * 1e5)).join()
    const [a, b, c] = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
    for (const { from, to } of parts) {
      for (let i = from; i < to; i += 3) {
        const face = index.slice(i, i + 3)
        ;[a, b, c].forEach((p, k) => p.fromArray(position, 3 * face[k]!))
        const normal = b.sub(a).cross(c.sub(a))
        for (const id of face) {
          const at = from + ':' + key(id)
          const sum = sums.get(at)
          if (sum) sum.add(normal)
          else sums.set(at, normal.clone())
        }
      }
    }
    const out = new Array<number>(position.length).fill(0)
    for (const { from, to } of parts)
      for (const id of new Set(index.slice(from, to)))
        sums
          .get(from + ':' + key(id))!
          .normalize()
          .toArray(out, 3 * id)
    return out
  }

  function geometry() {
    const out = new T.BufferGeometry()
    out.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    out.setAttribute('color', new T.Float32BufferAttribute(color, 3))
    out.setAttribute('stuff', new T.Float32BufferAttribute(stuffs, 1))
    out.setAttribute('normal', new T.Float32BufferAttribute(normals(), 3))
    out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    out.setAttribute('skinIndex', new T.Uint16BufferAttribute(bones, 4))
    out.setAttribute('skinWeight', new T.Float32BufferAttribute(shares, 4))
    out.setIndex(index)
    return out
  }
  return { loft, geometry, parts }
}
