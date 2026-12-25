/** Longer without an answer, and what became ready meanwhile is an old point. */
const TOO_LONG_AGO_MS = 90_000

/**
 * The big screen plays a new rally by itself, but only one that became ready while it was watching.
 * This counts the answers it has to take as known: the first one the server gave to this page (a
 * page starts with the copy from the last visit) and the first one after a long loss of the line.
 * 0 means that the server has not answered yet.
 */
export function createCatchUp(openedAt: number) {
  let turn = 0
  let answeredAt = 0
  return (at: number | null) => {
    if (at === null || at < openedAt) return turn
    if (!turn || at - answeredAt > TOO_LONG_AGO_MS) turn += 1
    answeredAt = at
    return turn
  }
}
