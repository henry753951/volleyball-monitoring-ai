/**
 * Works out who won a rally from what happened next. Pure rules without database access, so they
 * can be measured against labelled matches.
 */
import type { RallySigns } from './rally-signs.js'

export type Side = 'LEFT' | 'RIGHT'
export type OutcomeBasis = 'next_serve' | 'set_point' | 'team_activity'

/** A server stands this close to, or behind, a baseline (share of the court length). */
const SERVE_ZONE = 0.12
/** A deep receiver can stand in the serve zone too; without a serve label only outside counts. */
const OUTSIDE = 0.02
const NET = 0.5
/** Nobody receives a serve this close to the net. */
const NEAR_NET = 0.1
/** After a longer pause a rally may be missing in between. */
export const MAX_GAP_US = 150_000_000n
const DECIDING_SET = 5

export interface FirstContact {
  courtX: number | null
  /** Marked as a serve by a person, or seen as serving by the model. */
  isServe: boolean
  /** The serve was not seen and this is its reception: the other side served. */
  isReception?: boolean
}

export function servingSide(contact: FirstContact | null): Side | null {
  if (!contact || contact.courtX === null) return null
  if (contact.isReception && !contact.isServe)
    return contact.courtX < NET - NEAR_NET
      ? 'RIGHT'
      : contact.courtX > NET + NEAR_NET
        ? 'LEFT'
        : null
  const margin = contact.isServe ? SERVE_ZONE : -OUTSIDE
  if (contact.courtX < margin) return 'LEFT'
  if (contact.courtX > 1 - margin) return 'RIGHT'
  return null
}

/** Between two sets the players warm up; what was cut out before a pause this long is not played. */
const BREAK_US = 100_000_000n
/** The break between two sets takes three minutes; at its end both teams practise their serves. */
const PRACTICE_US = 150_000_000n
const PRACTICE_TOUCHES = 2
/** Only right after the start of a set: later a pause this long is a time-out. */
const WARM_UP_PIECES = 3

/**
 * Pieces of the recording that are no rally: nobody touched the ball, or a set had not begun yet.
 * Checked on 114 played rallies and 13 other pieces of one match: all 13 found, and one rally in
 * which no touch was seen. Another match with 128 rallies loses none.
 */
export function piecesNotPlayed(
  pieces: readonly {
    id: string
    startUs: bigint
    endUs: bigint
    startsSet: boolean
    /** Null while the analysis is not there yet. */
    touched: boolean | null
    touches?: number
  }[],
) {
  const result = new Set<string>()
  pieces.forEach((piece, index) => {
    if (piece.touched === false) result.add(piece.id)
    if (index > 0 && piece.startsSet)
      for (const item of pieces.slice(0, index).toReversed()) {
        if (piece.startUs - item.startUs > PRACTICE_US || item.startsSet) break
        if (item.touches !== undefined && item.touches <= PRACTICE_TOUCHES) result.add(item.id)
      }
    if (index > 0 && !piece.startsSet) return
    for (let step = Math.min(WARM_UP_PIECES, pieces.length - index - 1); step > 0; step -= 1) {
      const [last, next] = [pieces[index + step - 1]!, pieces[index + step]!]
      const inside = pieces.slice(index + 1, index + step).every(item => !item.startsSet)
      if (!inside || next.startsSet || next.startUs - last.endUs < BREAK_US) continue
      for (const item of pieces.slice(index, index + step)) result.add(item.id)
      break
    }
  })
  return result
}

/** The rallies that count. A side change that fell on a piece in between moves to the next rally. */
export function playedRallies(
  rallies: readonly OutcomeRally[],
  notPlayed: ReadonlySet<string>,
): OutcomeRally[] {
  let changed = false
  return rallies.flatMap(rally => {
    if (rally.sidesChanged) changed = !changed
    if (notPlayed.has(rally.id)) return []
    const sidesChanged = changed
    changed = false
    return [{ ...rally, sidesChanged }]
  })
}

const target = (setNumber: number) => (setNumber >= DECIDING_SET ? 15 : 25)

/** The only side for which one more point ends the set, if exactly one exists. */
export function closingSide(setNumber: number, left: number, right: number): Side | null {
  const closes = (own: number, rival: number) =>
    own + 1 >= target(setNumber) && own + 1 - rival >= 2
  const l = closes(left, right)
  const r = closes(right, left)
  return l === r ? null : l ? 'LEFT' : 'RIGHT'
}

export interface OutcomeRally {
  id: string
  programId: string
  setNumber: number
  startUs: bigint
  endUs: bigint
  human: Side | null
  /** A person said that nobody, or nobody known, got this point. */
  noPoint?: boolean
  /** The side of the team a person named as winner of the set that ends here. */
  setWinner?: Side | null
  firstContact: FirstContact | null
  /** Teams stand on other sides than in the rally before. */
  sidesChanged: boolean
  /** What else the analysis shows; null when it was not read. */
  signs: RallySigns | null
  /** Its analysis is still to come: the rally before then waits for this serve. */
  waiting?: boolean
}

/**
 * Weights of the signs, as log odds: 2.2 means right nine times out of ten. Counted on 128 rallies
 * of one match whose touches were found without any mark: the flight of the serve named the server
 * 118 times and was never wrong, a first touch at the line 110 of 110, the name of the play 110 of
 * 112, a reception 4 of 5, the celebration 74 of 92, the end of the ball 58 of 78. The weights are
 * lower than these counts, because the signs fail together when the ball is hard to see.
 */
const WEIGHT = {
  flight: 4.5,
  serverAtLine: 3.5,
  reception: 1.5,
  /** Without any other sign a reception still tells who served. */
  receptionAlone: 2.5,
  serveNamed: 2,
  serveMostlyNamed: 1,
  celebration: 1.3,
  landing: 1.1,
}
/** Less than this stays open. */
const SURE = 2.2
const NAMED_S = 0.3
const NAMED = 0.9
const MOSTLY_NAMED = 0.75
/**
 * A pause this long has room for a rally that was missed, whose winner then serves. The next serve
 * still decides, but not against everything the end of the rally showed.
 */
const LONG_PAUSE_US = 30_000_000n
const AFTER_LONG_PAUSE = 3.5

const signed = (side: Side | null, weight: number) =>
  side === 'LEFT' ? weight : side === 'RIGHT' ? -weight : 0

/** Log odds that the left side served. */
export function serveEvidence({
  firstContact,
  signs,
}: Pick<OutcomeRally, 'firstContact' | 'signs'>) {
  const server = servingSide(firstContact)
  const received = Boolean(firstContact?.isReception && !firstContact.isServe)
  const place = received
    ? signs?.serving
      ? WEIGHT.reception
      : WEIGHT.receptionAlone
    : WEIGHT.serverAtLine
  let sum = signed(server, place) + signed(signs?.flight ?? null, WEIGHT.flight)
  if (signs?.serving) {
    const { left, right } = signs.serving
    const total = left + right
    const share = Math.max(left, right) / (total || 1)
    if (total >= NAMED_S && share >= MOSTLY_NAMED)
      sum += signed(
        left > right ? 'LEFT' : 'RIGHT',
        share >= NAMED ? WEIGHT.serveNamed : WEIGHT.serveMostlyNamed,
      )
  }
  return sum
}

/** Log odds that the left side won, from the end of the rally itself. */
const endEvidence = (signs: RallySigns | null) =>
  signed(signs?.celebrating ?? null, WEIGHT.celebration) +
  signed(signs?.landing ?? null, WEIGHT.landing)

/**
 * Who won the last point of a set won the set, so mostly the team that was ahead. One rally too
 * many or too few hardly changes a clear lead, but it makes a narrow one worthless.
 */
function setEndEvidence(setNumber: number, left: number, right: number, open: number) {
  const lead = Math.abs(left - right)
  const ahead: Side = left > right ? 'LEFT' : 'RIGHT'
  if (lead === 0 || Math.max(left, right) + open < target(setNumber) - 2) return 0
  const exact = open === 0 && closingSide(setNumber, left, right) === ahead
  return signed(ahead, exact ? 3.5 : lead > open + 2 ? 3 : lead > open ? 1.5 : 0)
}

/**
 * The team that wins a rally serves the next one. That, the end of the rally and, at the end of a
 * set, the score are weighed together; what they leave unclear stays open. `ended` is false while
 * the match still runs: its last rally then waits for the next serve.
 */
export function inferOutcomes(rallies: readonly OutcomeRally[], ended: boolean) {
  const results = new Map<string, { side: Side; basis: OutcomeBasis }>()
  let left = 0
  let right = 0
  let open = 0
  rallies.forEach((rally, index) => {
    const previous = rallies[index - 1]
    if (previous && previous.setNumber !== rally.setNumber) {
      left = 0
      right = 0
      open = 0
    } else if (rally.sidesChanged) [left, right] = [right, left]
    const next = rallies[index + 1]
    const setEnds = next
      ? next.setNumber !== rally.setNumber || (next.sidesChanged && rally.setNumber < DECIDING_SET)
      : ended
    let result: { side: Side; basis: OutcomeBasis } | null = null
    if (rally.human === null && !rally.noPoint) {
      if (rally.setWinner) result = { side: rally.setWinner, basis: 'set_point' }
      else if (next ? !next.waiting : ended) {
        const end = endEvidence(rally.signs)
        let main = 0
        let basis: OutcomeBasis = 'next_serve'
        if (setEnds) {
          basis = 'set_point'
          main = setEndEvidence(rally.setNumber, left, right, open)
        } else if (next && next.programId === rally.programId) {
          const pause = next.startUs - rally.endUs
          const most = pause > LONG_PAUSE_US ? AFTER_LONG_PAUSE : Infinity
          if (pause <= MAX_GAP_US) main = Math.max(-most, Math.min(most, serveEvidence(next)))
          if (next.sidesChanged) main = -main
        }
        const sum = main + end
        if (Math.abs(sum) >= SURE)
          result = {
            side: sum > 0 ? 'LEFT' : 'RIGHT',
            // The basis says what a person should look at; the end alone is only a guess.
            basis: main * sum > 0 && Math.abs(main) >= SURE ? basis : 'team_activity',
          }
      }
      if (result) results.set(rally.id, result)
    }
    const winner = rally.human ?? result?.side ?? null
    if (winner === 'LEFT') left += 1
    else if (winner === 'RIGHT') right += 1
    else if (!rally.noPoint) open += 1
  })
  return results
}

export interface TeamLook {
  id: string
  left: readonly number[] | null
  right: readonly number[] | null
}

const MEMORY = 0.95
const dot = (a: readonly number[], b: readonly number[]) =>
  a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0)
const unit = (vector: readonly number[]) => {
  const length = Math.sqrt(dot(vector, vector)) || 1
  return vector.map(value => value / length)
}

/**
 * Compares what each side wears with the first rally. A change counts once two rallies in a row
 * agree, so one odd clip cannot swap the teams. Returns the first rally of every new arrangement.
 */
export function detectSideChanges(looks: readonly TeamLook[]): string[] {
  const seen = looks.flatMap(look =>
    look.left && look.right
      ? [{ id: look.id, left: unit(look.left), right: unit(look.right) }]
      : [],
  )
  const first = seen[0]
  if (!first) return []
  let home = [...first.left]
  let away = [...first.right]
  const swapped = seen.map(look => {
    const [h, a] = [unit(home), unit(away)]
    const keep = dot(look.left, h) + dot(look.right, a)
    const flip = dot(look.left, a) + dot(look.right, h) > keep
    const blend = (old: number[], now: number[]) =>
      old.map((value, index) => value * MEMORY + now[index]! * (1 - MEMORY))
    home = blend(home, flip ? look.right : look.left)
    away = blend(away, flip ? look.left : look.right)
    return flip
  })
  const changes: string[] = []
  let current = false
  for (let index = 1; index < seen.length - 1; index += 1)
    if (swapped[index] !== current && swapped[index + 1] !== current) {
      current = !current
      changes.push(seen[index]!.id)
    }
  return changes
}

/** Set number and side change of every rally when only the detected changes decide them. */
export function layoutFromChanges(
  rallies: readonly { id: string }[],
  changes: ReadonlySet<string>,
) {
  let setNumber = 1
  return rallies.map((rally, index) => {
    const sidesChanged = index > 0 && changes.has(rally.id)
    const startsSet = sidesChanged && setNumber < DECIDING_SET
    if (startsSet) setNumber += 1
    return { id: rally.id, setNumber, sidesChanged, startsSet }
  })
}

/** Points per physical side of the set a rally belongs to, after that rally. */
export function setWinnerSide(
  rallies: readonly OutcomeRally[],
  results: ReadonlyMap<string, { side: Side }>,
  lastIndex: number,
): Side | null {
  const last = rallies[lastIndex]
  if (!last) return null
  const won = (rally: OutcomeRally) => rally.human ?? results.get(rally.id)?.side ?? null
  // Whoever wins the last point wins the set, whatever a missed rally did to the count.
  const final = won(last)
  if (final) return final
  let balance = 0
  for (let index = lastIndex; index >= 0; index -= 1) {
    const rally = rallies[index]!
    if (rally.setNumber !== last.setNumber) break
    const side = won(rally)
    balance += side === 'LEFT' ? 1 : side === 'RIGHT' ? -1 : 0
    if (rally.sidesChanged && rallies[index - 1]?.setNumber === rally.setNumber) balance = -balance
  }
  return balance === 0 ? null : balance > 0 ? 'LEFT' : 'RIGHT'
}
