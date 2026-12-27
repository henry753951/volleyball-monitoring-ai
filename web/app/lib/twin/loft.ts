// Adapted from henry753951/volley-sim2real, web/src/features/lab/court, revision eef23f6.
/** Closed shapes with few flat faces, made of rings and tied to bones. */
import * as T from 'three'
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

/** Collects shapes into one geometry with bones, colours and a place in the number print. */
export function sculpture() {
  const position: number[] = []
  const color: number[] = []
  const uv: number[] = []
  const bones: number[] = []
  const shares: number[] = []
  const index: number[] = []
  const parts: Part[] = []

  function corner(p: T.Vector3, follow: Follow, paint: T.Color, [u, v]: Vec) {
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
  function loft(name: string, rings: Ring[], paint: Paint, place?: Place) {
    const from = index.length
    const tint = (r: number, c: number) => (paint instanceof T.Color ? paint : paint(r, c))
    const sides = rings[0]!.points.length
    // Faces of one colour share their corners. A border of two colours stays sharp.
    const known: { ink: T.Color; uv: Vec; id: number }[][] = []
    const at = (r: number, c: number, ink: T.Color, band: number, face: number) => {
      const { points, follow } = rings[r]!
      const uv = place?.(points[c]!, band, face) ?? NOWHERE
      const here = (known[r * sides + c] ??= [])
      const old = here.find(k => k.ink === ink && k.uv[0]! === uv[0]! && k.uv[1]! === uv[1]!)
      if (old) return old.id
      const id = corner(points[c]!, typeof follow === 'function' ? follow(c) : follow, ink, uv)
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

  function geometry() {
    const out = new T.BufferGeometry()
    out.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    out.setAttribute('color', new T.Float32BufferAttribute(color, 3))
    out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    out.setAttribute('skinIndex', new T.Uint16BufferAttribute(bones, 4))
    out.setAttribute('skinWeight', new T.Float32BufferAttribute(shares, 4))
    out.setIndex(index)
    return out
  }
  return { loft, geometry, parts }
}
