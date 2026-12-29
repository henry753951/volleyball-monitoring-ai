import type { CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import type { StageScene } from '~/lib/stage/stageLink'

/**
 * The big screen without anybody at the desk, like a broadcast: while the ball is played it shows the
 * match, in the pause the last rally that was analysed, and in a long one some boards. The next serve
 * always brings the match back.
 */

/** A rally that waited longer than this for its pause is no news any more. */
export const NEWS_MS = 60_000
/** With the search for rallies half a dozen seconds behind, a pause this long is no usual one. */
export const LONG_PAUSE_MS = 22_000
export const BOARD_MS = 10_000
const MOST_WAITING = 2
const BOARDS = ['sets', 'leaders', 'teams', 'speeds'] as const

export interface ProgrammeStage {
  /** The match or one of these boards is on air and nobody asked for anything else. */
  free: () => boolean
  /** The ball is being played now; null when nobody can tell, and then no pause is filled. */
  inPlay: () => boolean | null
  /** What is on air came by itself. */
  automatic: () => boolean
  settled: () => Promise<unknown>
  play: (rallyId: string) => void
  board: (scene: StageScene) => void
  live: () => void
}

export function createProgramme(stage: ProgrammeStage) {
  let waiting: { id: string; at: number }[] = []
  let running = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let board = 0
  async function go() {
    if (running) return
    running = true
    while (waiting.length && stage.free() && !stage.inPlay()) {
      await stage.settled()
      if (!stage.free() || stage.inPlay()) continue
      const next = waiting.shift()
      if (next && Date.now() - next.at <= NEWS_MS) {
        clearTimeout(timer)
        stage.play(next.id)
      }
    }
    running = false
    fill()
  }
  /** Nothing new and nobody serves: a board, and then the next one. */
  function fill(after = LONG_PAUSE_MS) {
    clearTimeout(timer)
    const pause = () => stage.inPlay() === false && stage.free()
    if (!pause()) return
    timer = setTimeout(() => {
      if (!pause()) return
      stage.board({ kind: BOARDS[board++ % BOARDS.length]! } as StageScene)
      fill(BOARD_MS)
    }, after)
  }
  return {
    add(ids: string[]) {
      const at = Date.now()
      waiting = [...waiting, ...ids.map(id => ({ id, at }))].slice(-MOST_WAITING)
      void go()
    },
    /** The ball came into play or is dead again. */
    turned() {
      clearTimeout(timer)
      if (!stage.inPlay()) void go()
      else if (stage.automatic()) stage.live()
    },
    go,
    clear() {
      clearTimeout(timer)
      waiting = []
    },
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

type Match = CoachMatchState['match']
export interface LiveState {
  /** What is happening on the court. */
  now: string
  /** What the system does meanwhile. */
  work: string
  /** Which rally that is about, for the clock of its work. */
  rallyId: string | null
}
/** The match and the system in a few words; the score belongs to a rally that is over. */
export function liveState(match: Match, autoReplay: boolean): LiveState {
  const rallies = match.rallies
    .filter(rally => !rally.not_played)
    .toSorted(
      (left, right) =>
        left.display_set_number - right.display_set_number ||
        left.display_ordinal - right.display_ordinal,
    )
  const last = rallies.at(-1)
  const now =
    match.in_play === undefined
      ? ''
      : match.in_play
        ? `第 ${(last?.display_ordinal ?? 0) + 1} 球進行中`
        : last
          ? '等待發球'
          : '等待第一球'
  const busy = rallies.findLast(
    rally => rally.work && ['clip', 'queue', 'analysis'].includes(rally.work.step),
  )
  if (!busy) return { now, work: '', rallyId: null }
  return {
    now,
    work: `第 ${busy.display_ordinal} 球${autoReplay ? '回放準備中' : '分析中'}`,
    rallyId: busy.id,
  }
}

/** What runs now and what comes, for the desk. */
export function programmeText(match: Match, air: StageScene | null, autoReplay: boolean): string {
  if (!autoReplay) return '停在直播，回放自己挑'
  if (air?.kind === 'rally') return '死球播回放，下一球發球就切回直播'
  if (air && air.kind !== 'live') return '暫停中輪播數據，發球就切回直播'
  if (match.in_play) return '這球打完，有新的回放就播'
  return liveState(match, true).rallyId ? '回放一好就播' : '有新的回放就播，暫停久了放數據'
}
