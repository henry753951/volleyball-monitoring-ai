/** Where the camera of the film stood, picture by picture. It pans with the ball, so whatever is
 * laid over the film needs the camera of that very moment and not the one of the hit. */
import * as T from 'three'
import type { MotionFrame, MotionMedia } from '~/utils/replay/motionLayers'
import { sensor, solveLens, type Lens } from './lens'
import { stableCourt } from './stableCourt'
import { chunkAt, type BallFrames } from './tracks'

const solved = new WeakMap<MotionFrame, Lens | null>()
/** The camera of one picture, from the lines of the court in it. */
export function lensOf(media: MotionMedia, chunks: BallFrames | null | undefined, index: number) {
  const key = media.frames[index]
  if (!key) return null
  const known = solved.get(key)
  if (known !== undefined) return known
  const chunk = chunkAt(chunks, index)
  if (!chunk) return null
  const lens = solveLens(
    stableCourt(chunk, index - Number(chunk.startFrameIndex)),
    media.width / media.height,
  )
  solved.set(key, lens)
  return lens
}

/** The lines are found anew in every picture; a real camera has weight. */
const CALM = 5
/** Further apart than this it is another camera: a cut, not a pan. */
const CUT_M = 1.5
/** The camera at any moment, also between two pictures. Null when no lines are found near it. */
export function lensAt(
  media: MotionMedia,
  chunks: BallFrames | null | undefined,
  at: number,
): Lens | null {
  const middle = lensOf(media, chunks, Math.round(at))
  const eye = new T.Vector3()
  const rotation = new T.Quaternion(0, 0, 0, 0)
  let [focal, rms, sum] = [0, 0, 0]
  let first = middle
  for (let i = Math.ceil(at - CALM); i <= at + CALM; i++) {
    const lens = lensOf(media, chunks, i)
    if (!lens) continue
    first ??= lens
    if (lens.eye.distanceTo(first.eye) > CUT_M * 4 || lens.rotation.angleTo(first.rotation) > 0.2)
      continue
    const weight = (1 - ((i - at) / (CALM + 1)) ** 2) ** 2
    const sign = lens.rotation.dot(first.rotation) < 0 ? -1 : 1
    eye.addScaledVector(lens.eye, weight)
    for (const key of ['x', 'y', 'z', 'w'] as const)
      rotation[key] += lens.rotation[key] * weight * sign
    focal += lens.focal * weight
    rms += lens.rms * weight
    sum += weight
  }
  if (!sum) return null
  return {
    eye: eye.divideScalar(sum),
    rotation: rotation.normalize(),
    focal: focal / sum,
    rms: rms / sum,
  }
}

/** Where a place in the hall is in the picture of the film, from 0 to 1. */
export function inFilm(lens: Lens, [x, y, z]: readonly number[], aspect: number) {
  const q = sensor(lens, new T.Vector3(x!, z!, y!))
  return { x: q.x, y: 0.5 + q.y * aspect }
}
