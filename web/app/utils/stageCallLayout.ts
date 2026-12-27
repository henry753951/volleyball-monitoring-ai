import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import { quietPlace, type Rect } from './quietPlace'
import type { RallyHit } from './stageRally'

const ROOM = { x: 48, y: 200, width: STAGE_WIDTH - 96, height: STAGE_HEIGHT - 340 }
type Spot = { x: number; y: number }
const textRoom = (text: string) =>
  20 + [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 28 : 17), 0)

/** Include both touches when an attack and its block share one decoded video frame. */
export function pendingCalls(
  hits: readonly RallyHit[],
  called: number,
  count: number,
  time: number,
) {
  const due = []
  for (let i = count - 1; i >= called; i--) {
    const hit = hits[i]
    if (!hit || time - hit.at >= 0.35) break
    due.unshift({ hit, id: i + 1 })
  }
  return due
}

/** Leave space for a block before the first caption appears. Never move a caption already being read. */
export function stageCallLayout(input: {
  at: Spot
  who: string | null
  number: string | null
  kmh: number | null
  players: Rect[]
  path: Spot[]
  blocked: Rect[]
  wing: 'left' | 'right' | null
}) {
  const { at, who, number, kmh, players, path, blocked, wing } = input
  const half = (ROOM.width - 56) / 2
  const side = { ...ROOM, x: wing === 'left' ? ROOM.x : ROOM.x + half + 56, width: half }
  const compact = number ? '#' + number : null
  const choices = [
    { who, kmh },
    { who: compact, kmh: null },
    { who: null, kmh: null },
  ]
  const avoid = blocked.map(rect => ({
    x: rect.x - 18,
    y: rect.y - 16,
    width: rect.width + 36,
    height: rect.height + 32,
  }))
  for (const room of wing ? [side, ROOM] : [ROOM]) {
    for (const option of choices) {
      const width = 156 + (option.who ? textRoom(option.who) : 0) + (option.kmh ? 220 : 0)
      if (width > room.width) continue
      const place = quietPlace({ width, height: 74 }, at, players, path, room, avoid)
      if (!place) continue
      return { ...option, place }
    }
  }
  return { who: null, kmh: null, place: null }
}
