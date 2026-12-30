import type { PrismaClient } from '@volleyball-monitoring/db'
import { JobStatus } from '@volleyball-monitoring/db/client'

/** Time between two looks at the database. Also the shortest gap between two pushes for one match. */
export const COACH_CHANGE_INTERVAL_MS = 1_500
/** `updatedAt` is set inside a transaction and only becomes visible at commit, so look back further. */
const LOOK_BACK_MS = 60_000

type WatchDatabase = Pick<
  PrismaClient,
  'analysisContactAssociationJob' | 'match' | 'matchSet' | 'rally'
>

interface ChangeWatcherOptions {
  database: WatchDatabase
  publish(matchId: string): void
  /** Nobody listening means no queries. */
  hasAudience(): boolean
  onError?(error: unknown): void
  now?(): number
  intervalMs?: number
}

/**
 * Clips and analyses are finished by the worker, another process that cannot reach the coach
 * sockets. This reads what coach pages show from the few rows that changed lately and reports the
 * matches they belong to. Keystrokes in a draft and AI percentages are left out on purpose.
 */
export function createCoachChangeWatcher(options: ChangeWatcherOptions) {
  const now = options.now ?? Date.now
  const intervalMs = options.intervalMs ?? COACH_CHANGE_INTERVAL_MS
  const seen = new Map<string, string>()
  let primed = false
  let stopped = true
  let timer: ReturnType<typeof setTimeout> | null = null

  async function recentRows() {
    const since = new Date(now() - LOOK_BACK_MS)
    const [rallies, matches, sets, associations] = await Promise.all([
      options.database.rally.findMany({
        where: { updatedAt: { gte: since } },
        select: {
          id: true,
          matchId: true,
          processingStatus: true,
          activeSubmissionId: true,
          scoreResolutionState: true,
          scoringCourtSide: true,
          scoringTeamId: true,
          sideAssignmentId: true,
          sideAssignmentReversed: true,
          setId: true,
          displaySetNumber: true,
          voidedAt: true,
        },
      }),
      options.database.match.findMany({
        where: { updatedAt: { gte: since } },
        select: {
          id: true,
          title: true,
          status: true,
          identityRevision: true,
          matchTeams: {
            orderBy: { teamId: 'asc' },
            select: { team: { select: { name: true, shortName: true } } },
          },
        },
      }),
      options.database.matchSet.findMany({
        where: { updatedAt: { gte: since } },
        select: {
          id: true,
          matchId: true,
          status: true,
          leftScore: true,
          rightScore: true,
          scoreRevision: true,
          winningTeamId: true,
        },
      }),
      options.database.analysisContactAssociationJob.findMany({
        where: { status: JobStatus.COMPLETED, completedAt: { gte: since } },
        select: {
          id: true,
          analysisRun: {
            select: { submission: { select: { rally: { select: { matchId: true } } } } },
          },
        },
      }),
    ])
    return [
      ...rallies.map(({ id, matchId, ...shown }) => ({ key: `rally:${id}`, matchId, shown })),
      ...matches.map(({ id, identityRevision, ...shown }) => ({
        key: `match:${id}`,
        matchId: id,
        shown: { ...shown, identityRevision: identityRevision.toString() },
      })),
      ...sets.map(({ id, matchId, ...shown }) => ({ key: `set:${id}`, matchId, shown })),
      ...associations.map(job => ({
        key: `association:${job.id}`,
        matchId: job.analysisRun.submission.rally.matchId,
        shown: {},
      })),
    ]
  }

  async function check() {
    if (!options.hasAudience()) {
      primed = false
      seen.clear()
      return
    }
    const changed = new Set<string>()
    for (const row of await recentRows()) {
      const signature = JSON.stringify(row.shown)
      if (seen.get(row.key) === signature) continue
      seen.set(row.key, signature)
      changed.add(row.matchId)
    }
    // Pages load the state themselves when they open; the first look is only a baseline.
    if (primed) for (const matchId of changed) options.publish(matchId)
    primed = true
  }

  function schedule() {
    if (stopped) return
    timer = setTimeout(() => {
      void check()
        .catch(error => options.onError?.(error))
        .finally(schedule)
    }, intervalMs)
    timer.unref()
  }

  return {
    check,
    start() {
      if (!stopped) return
      stopped = false
      schedule()
    },
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}
