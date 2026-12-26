/* A person has just named or corrected somebody: what follows from it is worked out at once, also
 * in a match that is long over. */
const KEEP_MS = 10 * 60_000
const wanted = new Map<string, number>()
export const wantNames = (matchId: string) => void wanted.set(matchId, Date.now())
/** Matches to look at now; each wish counts once, but the match stays in reach for a while. */
export function takeWanted() {
  const fresh = new Set<string>()
  for (const [matchId, at] of wanted) {
    if (Date.now() - Math.abs(at) > KEEP_MS) wanted.delete(matchId)
    else if (at > 0) {
      fresh.add(matchId)
      wanted.set(matchId, -at)
    }
  }
  return { fresh, inReach: [...wanted.keys()] }
}
