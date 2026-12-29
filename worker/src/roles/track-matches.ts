import type { AnalysisData } from '@volleyball-monitoring/contracts'

type Boxes = Pick<
  AnalysisData,
  'fpsNum' | 'fpsDen' | 'totalFrames' | 'frameOffsets' | 'trackIds' | 'frameBboxes'
>
/** Looks a second. */
const LOOKS = 6
const LEAST_LOOKS = 4
/** Shared part of the two boxes, over the time in which both are seen. */
const SAME = 0.5
/** Somebody else this close to being the same makes it unclear who it is. */
const UNCLEAR = 0.7

function overlap(a: Boxes['frameBboxes'][number], b: Boxes['frameBboxes'][number]) {
  const inside =
    Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) *
    Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
  const area = (box: typeof a) => (box.x2 - box.x1) * (box.y2 - box.y1)
  return inside / (area(a) + area(b) - inside || 1)
}

/**
 * Who of an earlier analysis is who in a new one of the same recording. Numbers of tracks mean
 * nothing beyond one analysis, so people are found again where they stand: `shift` frames later or
 * earlier when the clip was cut elsewhere. Whoever is not clearly the same is left out.
 */
export function matchTracks(before: Boxes, now: Boxes, shift = 0): Map<number, number> {
  const step = Math.max(1, Math.round(now.fpsNum / now.fpsDen / LOOKS))
  const looks = { before: new Map<number, number>(), now: new Map<number, number>() }
  const shared = new Map<number, Map<number, number>>()
  const count = (seen: Map<number, number>, id: number) => seen.set(id, (seen.get(id) ?? 0) + 1)
  for (let frame = 0; frame < Number(now.totalFrames); frame += step) {
    const old = frame - shift
    if (old < 0 || old >= Number(before.totalFrames)) continue
    for (let i = before.frameOffsets[old]!; i < before.frameOffsets[old + 1]!; i += 1)
      count(looks.before, before.trackIds[i]!)
    for (let j = now.frameOffsets[frame]!; j < now.frameOffsets[frame + 1]!; j += 1) {
      count(looks.now, now.trackIds[j]!)
      for (let i = before.frameOffsets[old]!; i < before.frameOffsets[old + 1]!; i += 1) {
        const part = overlap(before.frameBboxes[i]!, now.frameBboxes[j]!)
        if (!part) continue
        const row = shared.get(before.trackIds[i]!) ?? new Map<number, number>()
        row.set(now.trackIds[j]!, (row.get(now.trackIds[j]!) ?? 0) + part)
        shared.set(before.trackIds[i]!, row)
      }
    }
  }
  const pairs = [...shared].flatMap(([old, row]) =>
    [...row].flatMap(([next, sum]) => {
      const both = Math.min(looks.before.get(old)!, looks.now.get(next)!)
      return both < LEAST_LOOKS ? [] : [{ old, next, same: sum / both }]
    }),
  )
  return new Map(
    pairs
      .filter(
        pair =>
          pair.same >= SAME &&
          pairs.every(
            other =>
              other === pair ||
              (other.old !== pair.old && other.next !== pair.next) ||
              other.same < pair.same * UNCLEAR,
          ),
      )
      .map(pair => [pair.old, pair.next]),
  )
}
