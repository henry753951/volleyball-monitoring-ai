/**
 * The serve that decides a point is seen by the search for rallies some seconds after it was hit,
 * long before that rally is over and analysed. Pure rules without database access.
 */
import type { OutcomeRally, Side } from './rally-outcome.js'

export interface SeenServe {
  programId: string
  /** When the rally was found to begin; a little before the serve. */
  startUs: bigint
  side: Side
}

/** The search and the cut of a rally place its beginning a little differently. */
const SAME_RALLY_US = 3_000_000n

/**
 * Tells every rally without an analysis who was seen to serve it, and adds the rally that is being
 * played now, so that the one before it can be decided.
 */
export function withSeenServes(
  rallies: readonly OutcomeRally[],
  serves: readonly SeenServe[],
): OutcomeRally[] {
  const told = rallies.map(rally => {
    if (!rally.waiting) return rally
    const seen = serves.find(
      serve =>
        serve.programId === rally.programId &&
        serve.startUs >= rally.startUs - SAME_RALLY_US &&
        serve.startUs < rally.endUs,
    )
    return seen ? { ...rally, waiting: false, seenServing: seen.side } : rally
  })
  const last = rallies.at(-1)
  const next = serves
    .filter(serve => last && serve.programId === last.programId && serve.startUs >= last.endUs)
    .toSorted((a, b) => (a.startUs < b.startUs ? -1 : 1))[0]
  if (!last || !next) return told
  return [
    ...told,
    {
      id: `playing at ${next.startUs}`,
      programId: next.programId,
      setNumber: last.setNumber,
      startUs: next.startUs,
      endUs: next.startUs,
      human: null,
      firstContact: null,
      sidesChanged: false,
      signs: null,
      seenServing: next.side,
    },
  ]
}
