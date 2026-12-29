import type { StagePlayer, StageTransport } from '~/lib/stage/stageLink'

interface Monitor extends StagePlayer {
  followPart: (part: number) => void
}
const DRIFT_S = 0.8
const FRAME_S = 0.04

/** A local monitor receives observations every 200 ms. Only the stage owns the edit. */
export function createStageFollower() {
  let last: StageTransport | null = null
  function reset() {
    last = null
  }
  function follow(player: Monitor, value: StageTransport) {
    const own = player.transport()
    if (own.kind !== value.kind || !['match', 'rally', 'reel'].includes(value.kind)) return reset()
    // Each new reel clip has its own rally and zero. Jump directly, even if this
    // phone paired halfway through. A later report can cancel a pending load.
    if (value.kind === 'reel') {
      if (own.parts !== value.parts) return reset()
      if (!last || own.part !== value.part) player.followPart(value.part)
      if (own.part !== value.part) return reset()
    }
    if (own.rallyId !== value.rallyId) return reset()
    const before = last?.kind === value.kind && last.rallyId === value.rallyId ? last : null
    last = value
    if (value.ended) {
      if (own.kind === 'rally' && own.part > 0) player.control({ action: 'next' })
      return
    }
    if (value.kind === 'rally' && own.part !== value.part) {
      // Leaving the highlight also reports part zero while the final image
      // stands. Going back then would replay the whole rally on the phone.
      if (value.part > own.part && !own.ended && own.parts > 1) player.control({ action: 'next' })
      else if (value.part === 0 && before?.part === 1) player.control({ action: 'previous' })
      return
    }
    const error = value.at - own.at
    const moving = before && value.at !== before.at
    // A running reel also rewinds when it enters its close-up. Seeking the
    // monitor then would cancel that very shot.
    const restarted =
      before &&
      (value.kind !== 'reel' || own.ended || before.ended) &&
      value.at < 0.55 &&
      before.at - value.at > 0.6
    if (restarted && value.kind === 'rally' && (own.ended || before.ended)) {
      player.control({ action: 'restart' })
      return
    }
    const scrubbed = before?.paused && value.paused && Math.abs(value.at - before.at) > FRAME_S
    const closeUp = value.kind === 'rally' && value.part > 0
    // A seek cancels an orbit and can re-arm the same attack. A reel may run
    // ahead during the stage's impact hold. Correct only on entry or an edit.
    const catchUp = error > DRIFT_S && (!before || (value.kind !== 'reel' && moving))
    const align = !closeUp && (restarted || scrubbed || (!before && value.paused) || catchUp)
    if (align && Math.abs(error) > FRAME_S) player.control({ action: 'seek', at: value.at })
    else if (own.ended) return
    if (own.paused !== value.paused) player.control({ action: 'toggle' })
  }
  return { follow, reset }
}
