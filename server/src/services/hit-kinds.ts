import type { PrismaClient } from '@volleyball-monitoring/db'
import { Prisma, UserRole } from '@volleyball-monitoring/db/client'
import { domainError } from '../graphql/errors.js'

export const HIT_KINDS = ['serve', 'receive', 'set', 'spike', 'block'] as const
export type HitKind = (typeof HIT_KINDS)[number]
/** By analysis, then by hit. */
export type HitKinds = ReadonlyMap<string, ReadonlyMap<string, HitKind>>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/* Plain SQL, because this also runs with a database client from before the table. */
export async function readHitKinds(
  database: Pick<PrismaClient, '$queryRaw'>,
  analysisRunIds: readonly string[],
): Promise<HitKinds> {
  const kinds = new Map<string, Map<string, HitKind>>()
  if (!analysisRunIds.length) return kinds
  const rows = await database.$queryRaw<
    Array<{ analysisRunId: string; contactId: string; kind: HitKind }>
  >`
    SELECT "analysisRunId", "contactId", "kind" FROM "AnalysisHitKind"
    WHERE "analysisRunId" IN (${Prisma.join(analysisRunIds.map(id => Prisma.sql`CAST(${id} AS uuid)`))})
  `
  for (const row of rows) {
    const run = kinds.get(row.analysisRunId) ?? new Map<string, HitKind>()
    kinds.set(row.analysisRunId, run.set(row.contactId, row.kind))
  }
  return kinds
}

/** `null` gives the hit back to the AI. Returns the match, whose pages have to be told. */
export async function setHitKind(
  database: PrismaClient,
  actor: { id: string; role: UserRole },
  input: { analysisRunId: string; contactId: string; kind: string | null },
): Promise<string> {
  if (actor.role === UserRole.VIEWER) domainError('Insufficient role', 'FORBIDDEN')
  if (!UUID.test(input.analysisRunId) || !UUID.test(input.contactId))
    domainError('找不到這次擊球', 'BAD_USER_INPUT')
  const kind = HIT_KINDS.find(item => item === input.kind) ?? null
  if (input.kind !== null && !kind) domainError('沒有這種擊球', 'BAD_USER_INPUT')
  const run = await database.analysisRun.findFirst({
    where: {
      id: input.analysisRunId,
      OR: [
        { contactEvents: { some: { keyPointId: input.contactId } } },
        { contactEdits: { some: { contactId: input.contactId } } },
      ],
      submission: {
        rally: {
          match: {
            deletionRequestedAt: null,
            ...(actor.role === UserRole.ADMIN ? {} : { members: { some: { userId: actor.id } } }),
          },
        },
      },
    },
    select: { submission: { select: { rally: { select: { matchId: true } } } } },
  })
  if (!run) domainError('找不到這次擊球', 'NOT_FOUND')
  if (kind)
    await database.$executeRaw`
      INSERT INTO "AnalysisHitKind" ("analysisRunId", "contactId", "kind", "updatedByUserId")
      VALUES (CAST(${input.analysisRunId} AS uuid), CAST(${input.contactId} AS uuid), ${kind}, CAST(${actor.id} AS uuid))
      ON CONFLICT ("analysisRunId", "contactId") DO UPDATE
      SET "kind" = EXCLUDED."kind", "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = CURRENT_TIMESTAMP
    `
  else
    await database.$executeRaw`
      DELETE FROM "AnalysisHitKind"
      WHERE "analysisRunId" = CAST(${input.analysisRunId} AS uuid) AND "contactId" = CAST(${input.contactId} AS uuid)
    `
  return run.submission.rally.matchId
}
