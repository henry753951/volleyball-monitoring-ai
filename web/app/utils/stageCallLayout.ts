import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
import { quietPlace, type Rect } from './quietPlace'
import type { RallyHit } from './stageRally'

const ROOM = { x: 48, y: 48, width: STAGE_WIDTH - 96, height: STAGE_HEIGHT - 160 }
type Spot = { x: number; y: number }
const textRoom = (text: string) =>
  12 + [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 24 : 14), 0)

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
  compact?: boolean
  emphasis?: 'normal' | 'strong' | 'featured'
  divider?: number
  letters?: number
}) {
  const { at, who, number, kmh, players, path, blocked, wing } = input
  // A crop or a side camera can put the net well away from the centre.
  const divider = input.divider ?? STAGE_WIDTH / 2
  const side =
    wing === 'left'
      ? { ...ROOM, width: divider - ROOM.x - 14 }
      : { ...ROOM, x: divider + 14, width: ROOM.x + ROOM.width - divider - 14 }
  const compact = number ? '#' + number : null
  const size = input.emphasis === 'featured' ? 46 : input.emphasis === 'strong' ? 40 : 30
  const short = wing || input.compact || size > 30
  const choices = [
    { who: short ? compact : who, kmh: wing ? null : kmh, size },
    { who: compact, kmh: null, size },
    { who: null, kmh: null, size },
  ]
  // Lose the extra detail before shrinking the verb in a crowded play.
  if (size > 30) choices.push({ who: null, kmh: null, size: 34 })
  for (const room of wing ? [side, ROOM] : [ROOM]) {
    for (const option of choices) {
      const height = option.size > 30 ? option.size + 16 : short ? 44 : 48
      const word = (option.size + 2) * Math.max(2, input.letters ?? 2) + 26
      const width = word + (option.who ? textRoom(option.who) : 0) + (option.kmh ? 134 : 0)
      if (width > Math.min(room.width, 360)) continue
      const place = quietPlace({ width, height }, at, players, path, room, blocked)
      if (!place) continue
      const dx = place.x + place.width / 2 - at.x,
        dy = place.y + place.height / 2 - at.y
      if (Math.hypot(dx, dy) > 240 && (option.who || option.kmh || room !== ROOM)) continue
      return { ...option, place }
    }
  }
  return { who: null, kmh: null, place: null }
}
