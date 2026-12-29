import type { CoachRally } from '~/lib/coach/coachDomain'

/** An automatic replay that comes too late would show an old point. */
export const AUTO_WITHIN_MS = 40_000
const MOST_WAITING = 2

/**
 * The rallies that the big screen plays by itself. One that is ready while something else is on
 * waits for its turn, as long as it is news; nothing comes before what is on screen has settled.
 */
export function createAutoReplay(stage: {
  /** The match is on air and nothing else was asked for. */
  free: () => boolean
  settled: () => Promise<unknown>
  play: (rallyId: string) => void
}) {
  let waiting: { id: string; at: number }[] = []
  let running = false
  async function go() {
    if (running) return
    running = true
    while (waiting.length && stage.free()) {
      await stage.settled()
      if (!stage.free()) continue
      const next = waiting.shift()
      if (next && Date.now() - next.at <= AUTO_WITHIN_MS) stage.play(next.id)
    }
    running = false
  }
  return {
    add(ids: string[]) {
      const at = Date.now()
      waiting = [...waiting, ...ids.map(id => ({ id, at }))].slice(-MOST_WAITING)
      void go()
    },
    go,
    clear: () => (waiting = []),
  }
}

/** Being analysed when the screen opened: of a match that is on, the newest are still to come. */
const MOST_OPEN = 3
export function stillOpen(rallies: readonly CoachRally[]) {
  const done = rallies.findLastIndex(
    ({ submission }) => submission.analysis?.status === 'completed',
  )
  return rallies.slice(done + 1).slice(-MOST_OPEN)
}
