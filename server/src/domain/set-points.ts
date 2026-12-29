/**
 * Reads all rallies of a set together. The team that wins a rally serves the next one, a rally that
 * was not filmed needs a long pause, and a set ends exactly when a team has 25 points and leads by
 * two. The points that fit all of that best are taken, and a doubt in one place is settled by what
 * is known in the others. Pure rules without database access.
 */
import type { Side } from './rally-outcome.js'

export interface SetRally {
  /** Log odds that the left side served, and that it won by how the rally ended. */
  served: number
  ended: number
  /** The winner a person named. */
  human: Side | null
  /** A person said that nobody, or nobody known, got this point. */
  noPoint: boolean
  /** Seconds until the next rally of the set; null when the recording was interrupted. */
  pauseS: number | null
}

export interface SetPoint {
  side: Side
  /** How much better this winner fits than the other one, as log odds. */
  sure: number
  /** Winner of a rally right after this one that is not in the recording. */
  missed: Side | null
}

export type SetEnd = 'by the change of sides' | 'by the end of the match' | null

export interface SetPoints {
  points: (SetPoint | null)[]
  /** Whether the points could be made to fit the end of a set. */
  complete: boolean
}

const MOST_REMEMBERED = 60
const remembered = new Map<string, SetPoints>()

const SIDES = ['LEFT', 'RIGHT'] as const
/**
 * Between two of 125 rallies of a match there were 16 to 84 seconds, usually 21. With one left out
 * it were never less than 37.
 */
const ROOM_FOR_ONE_S = 34
const ROOM_FOR_TWO_S = 62
const MISSED_ONE = -4
const MISSED_TWO = -8
/** The last rally of a set is the one everybody films. */
const MISSED_LAST = -6
/** Nothing is known about the time between two recordings. */
const INTERRUPTED = -1
/** The set goes on although it is over, or ends although it is not. */
const PLAYS_ON = -8
/** A recording may also stop in the middle of a set. */
const STOPS_EARLY = -5
const MOST_EVIDENCE = 8
const MOST_SHORT = 3

const limited = (value: number) => Math.max(-MOST_EVIDENCE, Math.min(MOST_EVIDENCE, value))
const over = (own: number, rival: number, target: number) =>
  Math.max(own, rival) >= target && Math.abs(own - rival) >= 2

interface State {
  left: number
  right: number
  /** Who serves the next rally; null when that says nothing. */
  server: Side | null
  value: number
  path: { side: Side | null; missed: Side | null; before: State['path'] } | null
}

function best(
  rallies: readonly SetRally[],
  target: number,
  finished: SetEnd,
  forced?: { index: number; side: Side },
): State | null {
  let states: State[] = [{ left: 0, right: 0, server: null, value: 0, path: null }]
  rallies.forEach((rally, index) => {
    const last = index === rallies.length - 1
    const next = new Map<string, State>()
    const keep = (state: State) => {
      const key = `${state.left}:${state.right}:${state.server}`
      const known = next.get(key)
      if (!known || known.value < state.value) next.set(key, state)
    }
    for (const state of states) {
      const goesOn = over(state.left, state.right, target) ? PLAYS_ON : 0
      const servers = state.server ? [state.server] : SIDES
      const served = Math.max(
        ...servers.map(side => ((side === 'LEFT' ? 1 : -1) * limited(rally.served)) / 2),
      )
      const winners: readonly (Side | null)[] = rally.noPoint
        ? [null]
        : rally.human
          ? [rally.human]
          : forced?.index === index
            ? [forced.side]
            : SIDES
      for (const side of winners) {
        const ended = side === null ? 0 : ((side === 'LEFT' ? 1 : -1) * limited(rally.ended)) / 2
        const after = {
          left: state.left + Number(side === 'LEFT'),
          right: state.right + Number(side === 'RIGHT'),
          value: state.value + goesOn + served + ended,
        }
        if (last || rally.pauseS !== null)
          keep({ ...after, server: side, path: { side, missed: null, before: state.path } })
        if (last) {
          // The point that ended the set may be the one that was not filmed.
          if (finished === 'by the change of sides' && !over(after.left, after.right, target))
            for (const missed of SIDES)
              keep({
                left: after.left + Number(missed === 'LEFT'),
                right: after.right + Number(missed === 'RIGHT'),
                server: missed,
                value: after.value + MISSED_LAST,
                path: { side, missed, before: state.path },
              })
          continue
        }
        if (rally.pauseS === null) {
          keep({
            ...after,
            server: null,
            value: after.value + INTERRUPTED,
            path: { side, missed: null, before: state.path },
          })
          continue
        }
        if (rally.pauseS < ROOM_FOR_ONE_S || over(after.left, after.right, target)) continue
        for (const missed of SIDES)
          keep({
            left: after.left + Number(missed === 'LEFT'),
            right: after.right + Number(missed === 'RIGHT'),
            server: missed,
            value: after.value + MISSED_ONE,
            path: { side, missed, before: state.path },
          })
        // More than one: who got them is not known, so they are not counted either.
        if (rally.pauseS >= ROOM_FOR_TWO_S)
          keep({
            ...after,
            server: null,
            value: after.value + MISSED_TWO,
            path: { side, missed: null, before: state.path },
          })
      }
    }
    states = [...next.values()]
  })
  let found: State | null = null
  for (const state of states) {
    const early = finished === 'by the end of the match' ? STOPS_EARLY : PLAYS_ON
    const fair = !finished || over(state.left, state.right, target) ? 0 : early
    const value = state.value + fair
    if (!found || value > found.value) found = { ...state, value }
  }
  return found
}

/**
 * The winners of the rallies of one set. `finished` tells how it is known that the set is over,
 * `complete` whether its points could be made to fit the end of a set.
 */
export function pointsOfSet(
  rallies: readonly SetRally[],
  target: number,
  finished: SetEnd,
): SetPoints {
  // The same sets are asked for every few seconds while a match runs.
  const key = JSON.stringify([rallies, target, finished])
  const known = remembered.get(key)
  if (known) return known
  const result = readSet(rallies, target, finished)
  remembered.set(key, result)
  if (remembered.size > MOST_REMEMBERED) remembered.delete(remembered.keys().next().value!)
  return result
}

function readSet(rallies: readonly SetRally[], target: number, finished: SetEnd): SetPoints {
  // A recording that began in the middle of a set does not have all its points.
  const free = best(rallies, target, null)
  if (!free) return { points: rallies.map(() => null), complete: false }
  const complete = Math.max(free.left, free.right) >= target - MOST_SHORT
  const known = complete ? finished : null
  const whole = known ? best(rallies, target, known)! : free
  const chosen: { side: Side | null; missed: Side | null }[] = []
  for (let step = whole.path; step; step = step.before) chosen.push(step)
  chosen.reverse()
  const points = chosen.map(({ side, missed }, index) => {
    if (side === null) return null
    const rally = rallies[index]!
    const rival = rally.human
      ? null
      : best(rallies, target, known, { index, side: side === 'LEFT' ? 'RIGHT' : 'LEFT' })
    return { side, missed, sure: rival ? whole.value - rival.value : MOST_EVIDENCE }
  })
  return { points, complete: known !== null }
}
