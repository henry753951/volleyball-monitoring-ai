export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
interface Spot {
  x: number
  y: number
}
const BALL_ROOM = 34
const PLAYER_ROOM = 10

const shared = (one: Rect, other: Rect) =>
  Math.max(0, Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x)) *
  Math.max(0, Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y))
const grown = (rect: Rect, by: number): Rect => ({
  x: rect.x - by,
  y: rect.y - by,
  width: rect.width + by * 2,
  height: rect.height + by * 2,
})
const holds = (rect: Rect, spot: Spot) =>
  spot.x > rect.x &&
  spot.x < rect.x + rect.width &&
  spot.y > rect.y &&
  spot.y < rect.y + rect.height

/** What it costs to hide a player, or one place the ball will fly through, in pixels of distance. */
const HIDES_PLAYER = 900
const HIDES_BALL = 60
/** A word above or below its hit reads as somebody else's; one beside it does not. */
const UPRIGHT = 1.5

/**
 * Where a word can stand near a hit without hiding what people came to see: no player, not the ball
 * and not the way it is about to take. It stays with its hit: a word far away from the hands says
 * nothing, so in a crowd it rather covers a shoulder than leave.
 */
export function quietPlace(
  size: { width: number; height: number },
  at: Spot,
  players: readonly Rect[],
  path: readonly Spot[],
  room: Rect,
  /** What else stands on the picture. A word never lies on it; without a free place it stays away. */
  blocked: readonly Rect[] = [],
): Rect | null {
  let best: { rect: Rect; cost: number } | null = null
  for (let row = -10; row <= 6; row += 1)
    for (let column = -10; column <= 10; column += 1) {
      const rect = {
        ...size,
        x: at.x - size.width / 2 + column * size.width * 0.2,
        y: at.y - size.height / 2 + row * size.height * 0.4,
      }
      if (
        rect.x < room.x ||
        rect.y < room.y ||
        rect.x + rect.width > room.x + room.width ||
        rect.y + rect.height > room.y + room.height
      )
        continue
      if (blocked.some(other => shared(grown(rect, PLAYER_ROOM), other) > 0)) continue
      const crowd = players.reduce(
        (sum, player) => sum + shared(rect, grown(player, PLAYER_ROOM)),
        0,
      )
      const crossed = path.filter(spot => holds(grown(rect, BALL_ROOM), spot)).length
      // Never on the contact itself.
      if (holds(grown(rect, BALL_ROOM), at)) continue
      const far = Math.hypot(
        rect.x + rect.width / 2 - at.x,
        (rect.y + rect.height / 2 - at.y) * UPRIGHT,
      )
      const cost =
        far +
        (row > 0 ? 70 : 0) +
        (crowd / (rect.width * rect.height)) * HIDES_PLAYER +
        crossed * HIDES_BALL
      if (!best || cost < best.cost) best = { rect, cost }
    }
  return best?.rect ?? null
}
