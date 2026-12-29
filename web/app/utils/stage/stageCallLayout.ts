import { LAYER_S, STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'
import { quietPlace, type Rect } from './quietPlace'
import type { RallyHit } from './stageRally'

const ROOM = { x: 48, y: 48, width: STAGE_WIDTH - 96, height: STAGE_HEIGHT - 160 }
type Spot = { x: number; y: number }
export function playerCredit(name: string | null, number: string | null, short = true) {
  const tokens = name?.trim().split(/\s+/)
  const label = short ? tokens?.at(-1) : tokens?.join(' ')
  return [number && '#' + number, label].filter(Boolean).join(' ') || null
}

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
  const size = input.emphasis === 'featured' ? 58 : input.emphasis === 'strong' ? 48 : 32
  const kmh = input.kmh ?? null
  const name = who?.replace(/^#?\d+\s*/, '') ?? null
  const short = playerCredit(name, number)
  const full = playerCredit(name, number, false)
  const credits = [
    ...new Set([...(wing || input.compact ? [] : [full]), short, playerCredit(null, number), null]),
  ]
  // Keep the speed attached to the verb. The name has its own baseline on big calls.
  const choices = credits.map(credit => ({
    who: credit,
    kmh,
    size,
    stacked: size > 32 && !!credit,
  }))
  if (kmh) choices.push({ who: null, kmh, size: 36, stacked: false })
  choices.push({ who: null, kmh: null, size: Math.min(size, 34), stacked: false })
  for (const option of choices) {
    for (const room of wing ? [side, ROOM] : [ROOM]) {
      const height = (option.size > 32 ? option.size + 26 : 48) + (option.stacked ? 31 : 0)
      const word =
        (option.size + 2) * Math.max(2, input.letters ?? 2) + (option.size > 32 ? 40 : 26)
      const credit = option.who ? textRoom(option.who) : 0
      const reading = option.kmh ? (option.kmh >= 100 ? 166 : 144) : 0
      const width = option.stacked ? Math.max(word + reading, credit) : word + reading + credit
      if (width > Math.min(room.width, 360)) continue
      const place = quietPlace({ width, height }, at, players, path, room, blocked)
      if (!place) continue
      const dx = place.x + place.width / 2 - at.x,
        dy = place.y + place.height / 2 - at.y
      if (
        Math.hypot(dx, dy) > (option.kmh ? 335 : 265) &&
        (option.who || option.kmh || room !== ROOM)
      )
        continue
      if (wing && room === ROOM && option.who) continue
      return { ...option, place }
    }
  }
  return { who: null, place: null }
}
