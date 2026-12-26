/**
 * Who serves, by the rules of the game: a team serves with the same player until it loses the
 * serve, and its six players take their turns in a fixed order. So one name tells several others.
 */
export interface ServedRally {
  setNumber: number
  /** The team that served, when it is known. */
  teamId: string | null
  /** The player who was recognized as the server. */
  playerId: string | null
  /** A person said so. */
  byHand: boolean
}
const TURNS = 6

interface Turn {
  setNumber: number
  teamId: string
  /** Moves on wherever it is not known who served, because the count of turns is lost there. */
  stretch: number
  rallies: number[]
}

/** One player for all of them, or null when they do not agree. What a person said counts alone. */
function agreed(rallies: readonly ServedRally[], places: readonly number[]) {
  const known = places.map(at => rallies[at]!).filter(rally => rally.playerId)
  const said = known.filter(rally => rally.byHand)
  const names = new Set((said.length ? said : known).map(rally => rally.playerId!))
  return names.size === 1 ? { playerId: [...names][0]!, byHand: said.length > 0 } : null
}

/** The servers that follow from the known ones, by the place of the rally in the list. */
export function serversByOrder(rallies: readonly ServedRally[]): Map<number, string> {
  const turns: Turn[] = []
  let stretch = 0
  rallies.forEach((rally, at) => {
    if (!rally.teamId) {
      stretch += 1
      return
    }
    const last = turns.at(-1)
    if (
      last?.setNumber === rally.setNumber &&
      last.teamId === rally.teamId &&
      last.stretch === stretch
    )
      last.rallies.push(at)
    else turns.push({ setNumber: rally.setNumber, teamId: rally.teamId, stretch, rallies: [at] })
  })

  const found = new Map<number, string>()
  const fill = (places: readonly number[], playerId: string) => {
    for (const at of places) if (!rallies[at]!.playerId) found.set(at, playerId)
  }
  const orders = new Map<string, Turn[]>()
  for (const turn of turns) {
    const key = `${turn.setNumber}:${turn.teamId}:${turn.stretch}`
    orders.set(key, [...(orders.get(key) ?? []), turn])
  }
  for (const own of orders.values()) {
    const places = Array.from({ length: TURNS }, (_, place) =>
      own.filter((_turn, index) => index % TURNS === place).flatMap(turn => turn.rallies),
    )
    const whole = places.map(items => agreed(rallies, items))
    for (const [index, turn] of own.entries()) {
      const within = agreed(rallies, turn.rallies)
      if (within) fill(turn.rallies, within.playerId)
      const round = whole[index % TURNS]
      // Nobody has two places in the order: then the count of turns is wrong somewhere.
      const twice = whole.some(
        (other, place) => place !== index % TURNS && other?.playerId === round?.playerId,
      )
      if (!within && round && !twice) fill(turn.rallies, round.playerId)
    }
  }
  return found
}
