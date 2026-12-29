/** The ball in the picture of the film, without a gap: what was seen there, and where a fast ball
 * was lost, the way through the hall seen through the camera of that moment. */
import type { MotionMedia } from '~/utils/replay/motionLayers'
import { flight } from './director'
import { inFilm, lensAt } from './lensPath'
import { mix } from './refine'
import { videoBall, type BallFrames } from './tracks'

type Point = { x: number; y: number }
/** A ball that was seen somewhere else than it can have been, in widths of the picture. */
const ASTRAY = 0.07
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, (a.y - b.y) * 0.56)

export function ballPath(
  media: MotionMedia,
  chunks: BallFrames | null | undefined,
  from: number,
  to: number,
): (Point | null)[] {
  const space = flight(media)
  const aspect = media.width / media.height
  const rows = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => {
    const index = from + i
    const lens = space[index] && lensAt(media, chunks, index)
    return {
      seen: videoBall(chunks, index) ?? null,
      hall: lens ? inFilm(lens, space[index]!, aspect) : null,
    }
  })
  const path = rows.map(({ seen, hall }, i): Point | null => {
    if (!seen || (hall && far(seen, hall) < ASTRAY)) return seen
    // Alone against the hall, or against both neighbours, it was something else.
    const near = (step: number) => {
      const other = rows[i + step]?.seen
      return !!other && far(seen, other) < ASTRAY
    }
    return near(-1) || near(1) ? seen : null
  })
  // Between two sights the hall leads, moved so that it meets the film at both ends.
  const shift = (i: number) => {
    const [seen, hall] = [path[i], rows[i]?.hall]
    return seen && hall ? { x: seen.x - hall.x, y: seen.y - hall.y } : { x: 0, y: 0 }
  }
  let before = -1
  for (let i = 0; i <= path.length; i++) {
    if (i < path.length && !path[i]) continue
    for (let k = before + 1; k < i; k++) {
      const [a, b] = [path[before] ?? null, path[i] ?? null]
      const share = a && b ? (k - before) / (i - before) : a ? 0 : 1
      const hall = rows[k]!.hall
      if (hall) {
        const [p, q] = [shift(before), shift(i)]
        path[k] = { x: hall.x + mix(p.x, q.x, share), y: hall.y + mix(p.y, q.y, share) }
      } else if (a && b) path[k] = { x: mix(a.x, b.x, share), y: mix(a.y, b.y, share) }
    }
    before = i
  }
  return path
}
