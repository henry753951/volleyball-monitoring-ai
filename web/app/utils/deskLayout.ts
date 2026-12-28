/** Sizes of the desk in CSS pixels; the same rules as the styles of `pages/director/[matchId].vue`. */
const FIXED = 176
export const DESK_SETTINGS = 344
const EDGES = 32 + 24
const BARS = 44 + 14 + 13
export const SHELF_MIN = 92

/** Height that the column with the preview needs, and height that it gets. */
function column(width: number, height: number, shelf: number) {
  const wanted = ((height - FIXED - shelf) * 16) / 9
  const widest = Math.max(280, Math.min(360, width * 0.25))
  const list = Math.max(280, Math.min(widest, width - wanted - DESK_SETTINGS - EDGES))
  const air = Math.min(wanted, width - list - DESK_SETTINGS - EDGES)
  const next = Math.min(width - list - air - EDGES, Math.max(air * 0.66, DESK_SETTINGS))
  // Title, picture, the point with its button, the three steps; then the head, cards and switches.
  const above = 34 + (next * 9) / 16 + 54 + 68 + 8
  const picture = (((next - 18) / 4 - 6) * 9) / 16
  return {
    names: above + 36 + 8 + 34 + 8 + 34 + 8,
    pictures: above + 36 + 8 + 34 + picture + 8 + 34 + 8,
    room: height - BARS - shelf,
  }
}

/** How high the pictures below may become before the column with the preview is squeezed. */
export function shelfLimit(width: number, height: number) {
  let shelf = Math.round(height * 0.5)
  while (shelf > SHELF_MIN) {
    const { names, room } = column(width, height, shelf)
    if (names <= room) break
    shelf -= 2
  }
  return Math.max(SHELF_MIN, shelf)
}
/** The scenarios give up their small pictures before the handle has to stop. */
export function scenarioNamesOnly(width: number, height: number, shelf: number) {
  const { pictures, room } = column(width, height, shelf)
  return pictures > room
}
/** What it is until somebody moves the handle. */
export const shelfUsual = (width: number, height: number) =>
  Math.min(shelfLimit(width, height), Math.round(Math.max(SHELF_MIN, Math.min(260, height * 0.23))))
