/**
 * Works out who won a rally from what happened next. Pure rules without database access, so they
 * can be measured against labelled matches.
 */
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
  }[],
) {
  const result = new Set<string>()
  pieces.forEach((piece, index) => {
    if (piece.touched === false) result.add(piece.id)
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

const other = (side: Side): Side => (side === 'LEFT' ? 'RIGHT' : 'LEFT')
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
  /** Which team the model saw celebrating; weaker than the next serve. */
  teamActivity: Side | null
}

/**
 * The team that wins a rally serves the next one. `ended` is false while the match still runs:
 * its last rally then waits for the next serve.
 */
export function inferOutcomes(rallies: readonly OutcomeRally[], ended: boolean) {
  const results = new Map<string, { side: Side; basis: OutcomeBasis }>()
  let left = 0
  let right = 0
  rallies.forEach((rally, index) => {
    const previous = rallies[index - 1]
    if (previous && previous.setNumber !== rally.setNumber) {
      left = 0
      right = 0
    } else if (rally.sidesChanged) [left, right] = [right, left]
    const next = rallies[index + 1]
    const setEnds = Boolean(
      next && (next.setNumber !== rally.setNumber || next.sidesChanged) && rally.setNumber < 5,
    )
    let result: { side: Side; basis: OutcomeBasis } | null = null
    if (rally.human === null && !rally.noPoint) {
      if (rally.setWinner) result = { side: rally.setWinner, basis: 'set_point' }
      else if (setEnds || (next && next.setNumber !== rally.setNumber)) {
        const side = closingSide(rally.setNumber, left, right)
        if (side) result = { side, basis: 'set_point' }
      } else if (
        next &&
        next.programId === rally.programId &&
        next.startUs - rally.endUs <= MAX_GAP_US
      ) {
        const server = servingSide(next.firstContact)
        if (server)
          result = { side: next.sidesChanged ? other(server) : server, basis: 'next_serve' }
      }
      if (!result && rally.teamActivity && (next || ended))
        result = { side: rally.teamActivity, basis: 'team_activity' }
      if (result) results.set(rally.id, result)
    }
    const winner = rally.human ?? result?.side ?? null
    if (winner === 'LEFT') left += 1
    if (winner === 'RIGHT') right += 1
  })
  return results
}

/** Seconds at the end of a clip in which a team celebrates a point. */
const CELEBRATION_S = 5
const MINIMUM_EVIDENCE = 4
const MINIMUM_SHARE = 0.8

/** The model's group activity, reduced to one side only when it is clearly one-sided. */
export function celebratingSide(
  frames: readonly { frame_index: string | number; label: string; confidence: number }[],
  totalFrames: number,
  durationS: number,
): Side | null {
  if (!(totalFrames > 0) || !(durationS > 0)) return null
  const from = totalFrames * (1 - CELEBRATION_S / durationS)
  let left = 0
  let right = 0
  for (const frame of frames) {
    if (Number(frame.frame_index) <= from) continue
    if (frame.label === 'l_winpoint') left += frame.confidence
    if (frame.label === 'r_winpoint') right += frame.confidence
  }
  const total = left + right
  if (total <= MINIMUM_EVIDENCE) return null
  if (left / total >= MINIMUM_SHARE) return 'LEFT'
  if (right / total >= MINIMUM_SHARE) return 'RIGHT'
  return null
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
