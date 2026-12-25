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

/**
 * Where a word can stand near a hit without hiding what people came to see: no player, not the ball
 * and not the way it is about to take. Of the free places the nearest one wins.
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
  for (let row = -6; row <= 2; row += 1)
    for (let column = -5; column <= 5; column += 1) {
      const rect = {
        ...size,
        x: at.x - size.width / 2 + column * size.width * 0.45,
        y: at.y - size.height / 2 + row * size.height * 0.9,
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
      const crossed = [at, ...path].filter(spot => holds(grown(rect, BALL_ROOM), spot)).length
      const far = Math.hypot(rect.x + rect.width / 2 - at.x, rect.y + rect.height / 2 - at.y)
      const cost = far + crowd * 0.5 + crossed * 400
      if (!best || cost < best.cost) best = { rect, cost }
    }
  return best?.rect ?? (blocked.length ? null : { ...size, x: room.x, y: room.y })
}
