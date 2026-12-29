import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { fit } from './refine'

const MOST = 65_535
const SURE = 64
const RADIUS = 5
const CUT = 0.03 * MOST
const NOISE = 0.002 * MOST

type Point = { x: number; y: number }
type Observations = Map<number, { point: Point; confidence: number }>

/**
 * A block never changes, and the next frame looks at almost the same neighbours: what was read or
 * worked out once is kept as long as the block itself.
 */
function kept<T>(work: (chunk: AnalysisFrameChunk, local: number) => T) {
  const known = new WeakMap<AnalysisFrameChunk, Map<number, T>>()
  return (chunk: AnalysisFrameChunk, local: number): T => {
    let frames = known.get(chunk)
    if (!frames) known.set(chunk, (frames = new Map()))
    let value = frames.get(local)
    if (value === undefined) frames.set(local, (value = work(chunk, local)))
    return value
  }
}

/** Keep landmark ids, never their positions in the variable-length frame arrays. */
const read = kept((chunk, local) => {
  const points: Observations = new Map()
  if (!Number.isInteger(local) || local < 0 || local >= chunk.frameCount) return points
  const start = chunk.courtKeypointFrameOffsets[local] ?? 0
  const end = chunk.courtKeypointFrameOffsets[local + 1] ?? start
  for (let i = start; i < end; i++) {
    const id = chunk.courtKeypointIds[i]
    const point = chunk.courtKeypointPositions[i]
    const confidence = chunk.courtKeypointConfidences[i] ?? 0
    if (id !== undefined && point && confidence >= SURE) points.set(id, { point, confidence })
  }
  return points
})

/** Compare consecutive frames. A bad corner alone should not split an otherwise steady view. */
function sameShot(a: Observations, b: Observations) {
  let common = 0
  let steady = 0
  for (const [id, { point }] of a) {
    const other = b.get(id)?.point
    if (!other) continue
    common++
    if (Math.hypot(point.x - other.x, point.y - other.y) < CUT) steady++
  }
  return steady * 2 > common
}

/* Filled again for every mark of every frame, instead of thousands of small objects a second. */
const samples = () => Array.from({ length: 2 * RADIUS + 1 }, () => ({ t: 0, v: 0 }))
const alongX = samples()
const alongY = samples()
function put(sample: { t: number; v: number }, t: number, v: number) {
  sample.t = t
  sample.v = v
}

/**
 * Display-only image coordinates in the chunk's 0..65535 units. Keep the current frame's
 * visibility mask and stop at empty frames, shot changes and chunk edges.
 */
export const stableCourt = kept((chunk, local): Map<number, Point> => {
  const center = read(chunk, local)
  const result = new Map<number, Point>()
  if (!center.size) return result
  const window = [{ t: 0, points: center }]
  for (const step of [-1, 1]) {
    let previous = center
    for (let k = 1; k <= RADIUS; k++) {
      const t = step * k
      const points = read(chunk, local + t)
      if (!sameShot(previous, points)) break
      window.push({ t, points })
      previous = points
    }
  }
  for (const [id, { point, confidence }] of center) {
    let count = 0
    for (const { t, points } of window) {
      const sample = points.get(id)
      if (!sample || sample.confidence < confidence / 2) continue
      put(alongX[count]!, t, sample.point.x)
      put(alongY[count]!, t, sample.point.y)
      count++
    }
    const x = alongX.slice(0, count)
    const y = alongY.slice(0, count)
    // At a cut, fitting just two samples would be indistinguishable from the measurement.
    result.set(
      id,
      x.length < 3
        ? { ...point }
        : {
            x: Math.max(0, Math.min(MOST, fit(x, NOISE))),
            y: Math.max(0, Math.min(MOST, fit(y, NOISE))),
          },
    )
  }
  return result
})
