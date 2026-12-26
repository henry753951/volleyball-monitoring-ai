import type { PrismaClient } from '@volleyball-monitoring/db'

/** Builds of the current model; everything before it knew no ball in 3D. */
const CURRENT = 'volleyball-unified-'

/** Whether a match has only analyses that were made before the current model. */
export async function isLegacyMatch(database: PrismaClient, matchId: string): Promise<boolean> {
  const analysed = { submission: { rally: { matchId, voidedAt: null } }, supersededAt: null }
  const [current, any] = await Promise.all([
    database.analysisRun.findFirst({
      select: { id: true },
      where: { ...analysed, producerBuildId: { startsWith: CURRENT } },
    }),
    database.analysisRun.findFirst({ select: { id: true }, where: analysed }),
  ])
  return !current && Boolean(any)
}
