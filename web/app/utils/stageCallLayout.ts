import { LAYER_S, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'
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

/** Budget the exit before a third contact, using playback time rather than source time. */
export function callLifetime(
  normalMs: number,
  now: number,
  thirdAt: number | undefined,
  rate: number,
) {
  if (thirdAt == null || !(rate > 0)) return normalMs
  const roomMs = ((thirdAt - now) / rate - LAYER_S) * 1000
  return Math.min(normalMs, Math.max(320, Math.floor(roomMs)))
}

/** Leave space for a block before the first caption appears. Never move a caption already being read. */
export function stageCallLayout(input: {
  at: Spot
  who: string | null
  kmh?: number | null
  number: string | null
  players: Rect[]
  path: Spot[]
  blocked: Rect[]
  wing: 'left' | 'right' | null
  compact?: boolean
  emphasis?: 'normal' | 'strong' | 'featured'
  divider?: number
  letters?: number
}) {
  const { at, who, number, players, path, blocked, wing } = input
  // A crop or a side camera can put the net well away from the centre.
  const divider = input.divider ?? STAGE_WIDTH / 2
  const side =
    wing === 'left'
      ? { ...ROOM, width: divider - ROOM.x - 14 }
      : { ...ROOM, x: divider + 14, width: ROOM.x + ROOM.width - divider - 14 }
  const compact = number ? '#' + number : null
  const size = input.emphasis === 'featured' ? 58 : input.emphasis === 'strong' ? 48 : 32
  const short = wing || input.compact || size > 32
  // Prefer one line. At the net stack the speed with the attack before losing the number.
  const kmh = input.kmh ?? null
  const name = short ? compact : who
  const choices = [
    ...(kmh
      ? [
          { who: name, kmh, size, stacked: false },
          { who: name, kmh, size, stacked: true },
          { who: null, kmh, size: Math.min(44, size), stacked: true },
        ]
      : []),
    { who: name, kmh: null, size, stacked: false },
    { who: null, kmh: null, size, stacked: false },
  ]
  if (size > 32) choices.push({ who: null, kmh: null, size: 34, stacked: false })
  for (const room of wing ? [side, ROOM] : [ROOM]) {
    for (const option of choices) {
      const height = (option.size > 32 ? option.size + 26 : 48) + (option.stacked ? 46 : 0)
      const word =
        (option.size + 2) * Math.max(2, input.letters ?? 2) + (option.size > 32 ? 40 : 26)
      const title = word + (option.who ? textRoom(option.who) : 0)
      const reading = option.kmh ? (option.kmh >= 100 ? 166 : 144) : 0
      const width = option.stacked ? Math.max(title, reading) : title + reading
      if (width > Math.min(room.width, 360)) continue
      const place = quietPlace({ width, height }, at, players, path, room, blocked)
      if (!place) continue
      const dx = place.x + place.width / 2 - at.x,
        dy = place.y + place.height / 2 - at.y
      if (Math.hypot(dx, dy) > 240 && (option.who || option.kmh || room !== ROOM)) continue
      return { ...option, place }
    }
  }
  return { who: null, place: null }
}
