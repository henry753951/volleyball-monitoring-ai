import type { CoachMatchState, CoachRally } from '~/lib/coach/coachDomain'
import type { StageScene } from '~/lib/stage/stageLink'

/**
 * The big screen without anybody at the desk. It always runs a rally behind: every rally comes on as
 * soon as it is known how it ended, is told again as the desk wants it, and then the score waits for
 * the next one. The live picture has no part in it, so nothing has to be cut off for a serve.
 */

/** More than this and the oldest are left out, so that the programme catches up. */
export const MOST_BEHIND = 3
/** Whoever won is mostly known with the next serve. After the last rally of a set nobody waits. */
export const PATIENCE_MS = 40_000

export interface ProgrammeStage {
  /** The programme is on and waits for a rally. */
  free: () => boolean
  settled: () => Promise<unknown>
  play: (rallyId: string) => void
}

export function createProgramme(stage: ProgrammeStage) {
  let waiting: string[] = []
  let running = false
  async function go() {
    if (running) return
    running = true
    while (waiting.length && stage.free()) {
      await stage.settled()
      if (!stage.free()) continue
      const next = waiting.shift()
      if (next) stage.play(next)
    }
    running = false
  }
  return {
    add(ids: readonly string[]) {
      waiting = [...waiting, ...ids.filter(id => !waiting.includes(id))].slice(-MOST_BEHIND)
      void go()
    },
    go,
    /** Others wait already: this one is told once and not again. */
    behind: () => waiting.length > 0,
    clear: () => (waiting = []),
  }
}

/** Its analysis is there, and it is known who won, or not going to be known soon. */
export function isTold(rally: CoachRally, waitedMs: number) {
  if (rally.submission.analysis?.status !== 'completed') return false
  const open = !rally.scoring_team_id && ['serve', 'winner', 'set'].includes(rally.work?.step ?? '')
  return !open || waitedMs >= PATIENCE_MS
}

type Match = CoachMatchState['match']
const inOrder = (match: Match) =>
  match.rallies
    .filter(rally => !rally.not_played)
    .toSorted(
      (left, right) =>
        left.display_set_number - right.display_set_number ||
        left.display_ordinal - right.display_ordinal,
    )

export interface LiveState {
  /** What is happening on the court. */
  now: string
  /** What the system does meanwhile. */
  work: string
  /** Which rally that is about, for the clock of its work. */
  rallyId: string | null
}
/** The match and the system in a few words; the score belongs to a rally that is over. */
export function liveState(match: Match): LiveState {
  const rallies = inOrder(match)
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
  return busy
    ? { now, work: `第 ${busy.display_ordinal} 球分析中`, rallyId: busy.id }
    : { now, work: '', rallyId: null }
}

const STEPS: Partial<Record<NonNullable<CoachRally['work']>['step'], string>> = {
  clip: '剪輯中',
  queue: '等待分析',
  analysis: '分析中',
  serve: '核對誰得分',
  winner: '核對誰得分',
  set: '核對誰得分',
}
export interface Coming {
  head: string
  /** What is being done for it, empty while it is not over yet. */
  step: string
  rallyId: string | null
}
/** What the programme waits for, after the rally that it showed last. */
export function comingNext(match: Match, shownId: string | null, live: boolean): Coming {
  const rallies = inOrder(match)
  const next = rallies[rallies.findIndex(rally => rally.id === shownId) + 1]
  if (next)
    return {
      head: `下一球：第 ${next.display_ordinal} 球`,
      step: next.work ? (STEPS[next.work.step] ?? '') : '馬上播',
      rallyId: next.id,
    }
  if (!live) return { head: '比賽結束', step: '', rallyId: null }
  return { head: '等待下一球', step: match.in_play ? '正在打' : '等待發球', rallyId: null }
}

/** 「3 分鐘前」: how old the score is that the audience sees. */
export function agoWords(rally: CoachRally | null, now: number) {
  const at = Date.parse(rally?.submission.submitted_at ?? '')
  if (!Number.isFinite(at)) return ''
  const minutes = Math.floor((now - at) / 60_000)
  return minutes < 1 ? '剛剛' : minutes < 60 ? `${minutes} 分鐘前` : ''
}

/** What runs now and what comes, for the desk. */
export function programmeText(match: Match, air: StageScene | null, automatic: boolean): string {
  if (!automatic) return '停在直播，回放自己挑'
  if (air?.kind === 'rally') return '播完重播就回到比分，等下一球'
  if (air && air.kind !== 'auto') return '播完或切回自動導播就繼續'
  return liveState(match).rallyId ? '下一球分析好就播' : '有新的一球就播'
}
