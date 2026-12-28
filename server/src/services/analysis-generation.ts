import type { PrismaClient } from '@volleyball-monitoring/db'

/** Only the pre-3D multitask family warrants the legacy badge. A new build name
 * by itself says nothing about whether a recording has ball trajectories. */
export async function isLegacyMatch(database: PrismaClient, matchId: string): Promise<boolean> {
  const builds = await database.analysisRun.groupBy({
    by: ['producerBuildId'],
    where: { submission: { rally: { matchId, voidedAt: null } }, supersededAt: null },
  })
  return (
    builds.length > 0 &&
    builds.every(row => row.producerBuildId.startsWith('volleyball-multitask-'))
  )
}
