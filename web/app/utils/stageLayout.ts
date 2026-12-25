import type { Rect } from './quietPlace'

/**
 * Where everything on the big screen stands. Each part says how large it is and where it would like
 * to be; nobody has to know the others. What is placed first keeps its place, the next one moves
 * along its edge until it is free, then tries its other places, and only then gets smaller.
 */
export type Anchor =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'middle-left'
  | 'middle-right'
  | 'bottom'
export interface StagePart {
  id: string
  /** The pictures it lies in, from the outside in. Two pictures beside each other never meet. */
  scope: readonly string[]
  /** Smaller comes first. An outer picture always comes before the ones in it. */
  order: number
  width: number
  height: number
  /** In the order it likes them. */
  places: readonly Anchor[]
  /** The smallest size at which it can still be read from the stands. */
  smallest: number
}
export interface StageBlock {
  id: string
  scope: readonly string[]
  rect: Rect
}
export interface Placed extends Rect {
  scale: number
}

const SCREEN = { width: 1_920, height: 1_080 }
/** Nothing comes closer to the edges, or to another part. */
const SAFE = { x: 48, y: 44 }
const GAP = 18
const STEPS = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52]
/** A part that has moved farther than this has nothing to do with its corner any more. */
const FARTHEST = SCREEN.height * 0.46

export const meet = (one: Rect, other: Rect, gap = 0) =>
  one.x < other.x + other.width + gap &&
  other.x < one.x + one.width + gap &&
  one.y < other.y + other.height + gap &&
  other.y < one.y + one.height + gap

const related = (one: readonly string[], other: readonly string[]) =>
  one.slice(0, other.length).every((id, index) => id === other[index])

function startAt(anchor: Anchor, width: number, height: number): Rect {
  const x = anchor.endsWith('left')
    ? SAFE.x
    : anchor.endsWith('right')
      ? SCREEN.width - SAFE.x - width
      : (SCREEN.width - width) / 2
  const y = anchor.startsWith('top')
    ? SAFE.y
    : anchor.startsWith('middle')
      ? (SCREEN.height - height) / 2
      : SCREEN.height - SAFE.y - height
  return { x, y, width, height }
}

/** Along the edge, away from the corner, until nothing is in the way. From halfway up, both ways. */
function free(anchor: Anchor, width: number, height: number, taken: readonly Rect[]): Rect | null {
  if (width > SCREEN.width - SAFE.x * 2) return null
  const start = startAt(anchor, width, height)
  const ways = anchor.startsWith('top') ? [1] : anchor.startsWith('middle') ? [-1, 1] : [-1]
  const found = ways.flatMap(way => slide(start, way, taken) ?? [])
  return (
    found.toSorted((one, other) => Math.abs(one.y - start.y) - Math.abs(other.y - start.y))[0] ??
    null
  )
}
function slide(start: Rect, way: number, taken: readonly Rect[]): Rect | null {
  const rect = { ...start }
  for (let turn = 0; turn <= taken.length; turn += 1) {
    const hit = taken.find(other => meet(rect, other, GAP - 0.01))
    if (!hit) return rect
    rect.y = way > 0 ? hit.y + hit.height + GAP : hit.y - GAP - rect.height
    if (
      Math.abs(rect.y - start.y) > FARTHEST ||
      rect.y < SAFE.y ||
      rect.y + rect.height > SCREEN.height - SAFE.y
    )
      return null
  }
  return null
}

/** The place of every part; one that fits nowhere is left out rather than laid over another. */
export function placeStage(
  parts: readonly StagePart[],
  blocks: readonly StageBlock[],
): Map<string, Placed> {
  const placed = new Map<string, Placed>()
  const done: StageBlock[] = [...blocks]
  const inOrder = parts.toSorted(
    (one, other) => one.scope.length - other.scope.length || one.order - other.order,
  )
  for (const part of inOrder) {
    if (!part.width || !part.height) continue
    const taken = done.filter(item => related(item.scope, part.scope)).map(item => item.rect)
    const scales = [...new Set([...STEPS.filter(step => step > part.smallest), part.smallest])]
    search: for (const scale of scales)
      for (const anchor of part.places) {
        const rect = free(anchor, part.width * scale, part.height * scale, taken)
        if (!rect) continue
        placed.set(part.id, { ...rect, scale })
        done.push({ id: part.id, scope: part.scope, rect })
        break search
      }
  }
  return placed
}
