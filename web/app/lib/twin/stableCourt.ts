import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { fit } from './refine'

const MOST = 65_535
const SURE = 64
const RADIUS = 5
const CUT = 0.03 * MOST
const NOISE = 0.002 * MOST

type Point = { x: number; y: number }
type Observations = Map<number, { point: Point; confidence: number }>

/** Keep landmark ids, never their positions in the variable-length frame arrays. */
function read(chunk: AnalysisFrameChunk, local: number) {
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
}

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

/**
 * Display-only image coordinates in the chunk's 0..65535 units. Keep the current frame's
 * visibility mask and stop at empty frames, shot changes and chunk edges.
 */
export function stableCourt(chunk: AnalysisFrameChunk, local: number): Map<number, Point> {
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
    const x = [],
      y = []
    for (const { t, points } of window) {
      const sample = points.get(id)
      if (!sample || sample.confidence < confidence / 2) continue
      x.push({ t, v: sample.point.x })
      y.push({ t, v: sample.point.y })
    }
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
}
