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

export type SetEnd = 'by the next set' | 'by the end of the match' | null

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
/** Log odds for the left side, as what they say for one of the two. */
const towards = (side: Side, odds: number) => ((side === 'LEFT' ? 1 : -1) * limited(odds)) / 2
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
      const served = Math.max(...servers.map(side => towards(side, rally.served)))
      const winners: readonly (Side | null)[] = rally.noPoint
        ? [null]
        : rally.human
          ? [rally.human]
          : forced?.index === index
            ? [forced.side]
            : SIDES
      for (const side of winners) {
        const ended = side === null ? 0 : towards(side, rally.ended)
        const after = {
          left: state.left + Number(side === 'LEFT'),
          right: state.right + Number(side === 'RIGHT'),
          value: state.value + goesOn + served + ended,
        }
        if (last || rally.pauseS !== null)
          keep({ ...after, server: side, path: { side, missed: null, before: state.path } })
        if (last) {
          // The point that ended the set may be the one that was not filmed.
          if (finished === 'by the next set' && !over(after.left, after.right, target))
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

/** A new set without a break, as in films that leave it out, or a break in the middle of a set. */
const NO_BREAK = -2
const BREAK_S = 100
/** A count so much less likely than the best one is given up; without that every rally costs more. */
const HOPELESS = 24
/** The first rally of a set was not filmed, so its server looks like the wrong one. */
const WRONG_OPENER = -3

/**
 * The rallies with which a new set begins, by the count alone. In some competitions the teams stay
 * on their sides after a set, so the change of sides does not tell all of them. A set is opened by
 * the team that did not open the one before: only that tells who got the last point.
 */
export function setStarts(
  rallies: readonly SetRally[],
  targetOf: (played: number) => number,
  /** Something else says that a set ends after the last rally. */
  closed: boolean,
): number[] {
  interface Count {
    left: number
    right: number
    server: Side | null
    /** Who served first in this set. */
    opener: Side
    value: number
    starts: readonly number[]
  }
  let counts = SIDES.map((opener): Count => ({
    left: 0,
    right: 0,
    server: opener,
    opener,
    value: 0,
    starts: [],
  }))
  rallies.forEach((rally, index) => {
    const next = new Map<string, Count>()
    const keep = (count: Count) => {
      const key = `${count.left}:${count.right}:${count.server}:${count.opener}:${count.starts.length}`
      const known = next.get(key)
      if (!known || known.value < count.value) next.set(key, count)
    }
    const add = (count: Count, side: Side | null, value: number): Count => ({
      ...count,
      left: count.left + Number(side === 'LEFT'),
      right: count.right + Number(side === 'RIGHT'),
      server: side,
      value: count.value + value,
    })
    const pause = rally.pauseS ?? Infinity
    for (const count of counts) {
      const target = targetOf(count.starts.length)
      const isOver = ({ left, right }: Count) => over(left, right, target)
      const rests = pause >= BREAK_S
      const leave = (after: Count) => {
        // What comes after the last one is not known yet.
        if (index === rallies.length - 1) return keep(after)
        const server = rally.pauseS === null ? null : after.server
        const stays = after.value + (rests ? NO_BREAK : 0)
        keep({ ...after, server, value: stays + (isOver(after) ? PLAYS_ON : 0) })
        if (!isOver(after)) return
        const value = after.value + (rests ? 0 : NO_BREAK)
        const starts = [...after.starts, index + 1]
        for (const opener of SIDES)
          keep({
            left: 0,
            right: 0,
            server: opener,
            opener,
            value: value + (opener === after.opener ? WRONG_OPENER : 0),
            starts,
          })
      }
      const served = Math.max(
        ...(count.server ? [count.server] : SIDES).map(side => towards(side, rally.served)),
      )
      for (const side of rally.noPoint ? [null] : rally.human ? [rally.human] : SIDES) {
        const after = add(count, side, served + (side ? towards(side, rally.ended) : 0))
        leave(after)
        if (isOver(after)) continue
        for (const missed of SIDES) {
          const one = add(after, missed, MISSED_ONE)
          // The point that ends a set may be the one that was not filmed, whatever the pause.
          if (pause >= ROOM_FOR_ONE_S || isOver(one)) leave(one)
          if (pause >= ROOM_FOR_TWO_S && !isOver(one))
            for (const second of SIDES) leave(add(one, second, MISSED_TWO - MISSED_ONE))
        }
      }
    }
    const values = [...next.values()]
    const most = values.reduce((top, { value }) => Math.max(top, value), -Infinity)
    counts = values.filter(({ value }) => value >= most - HOPELESS)
  })
  const fair = ({ left, right, value, starts }: Count) =>
    closed && !over(left, right, targetOf(starts.length)) ? value + PLAYS_ON : value
  const [first] = counts.toSorted((a, b) => fair(b) - fair(a))
  return [...(first?.starts ?? [])]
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
