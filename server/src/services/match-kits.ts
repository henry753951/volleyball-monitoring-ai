import { Prisma, UserRole } from '@volleyball-monitoring/db/client'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { domainError } from '../graphql/errors.js'

export interface MatchKits {
  /** `person` was chosen and stays; `shirts` was read from the picture. */
  by: 'person' | 'shirts'
  /** By team, so that it stays right when the teams change sides. */
  colors: Record<string, string>
}
const COLOR = /^#[0-9a-f]{6}$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseMatchKits(value: unknown): MatchKits | null {
  const kits = value as Partial<MatchKits> | null | undefined
  if (!kits || typeof kits !== 'object' || !kits.colors || typeof kits.colors !== 'object')
    return null
  const colors = Object.entries(kits.colors).filter(
    ([team, color]) => UUID.test(team) && typeof color === 'string' && COLOR.test(color),
  )
  return colors.length === 2
    ? { by: kits.by === 'person' ? 'person' : 'shirts', colors: Object.fromEntries(colors) }
    : null
}

/* Plain SQL, because this also runs with a database client from before the column. */
export async function readMatchKits(
  database: Pick<PrismaClient, '$queryRaw'>,
  matchId: string,
): Promise<MatchKits | null> {
  const [row] = await database.$queryRaw<Array<{ kitColors: unknown }>>`
    SELECT "kitColors" FROM "Match" WHERE "id" = CAST(${matchId} AS uuid)
  `
  return parseMatchKits(row?.kitColors)
}

/**
 * Keeps the colours of a match for everybody. What a person chose is never replaced by what was
 * read from the shirts; without colours the shirts are read again.
 */
export async function setMatchKits(
  database: PrismaClient,
  actor: { id: string; role: UserRole },
  input: { matchId: string; teamIds: readonly string[]; colors: readonly string[]; read: boolean },
): Promise<MatchKits | null> {
  if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.OPERATOR)
    domainError('Insufficient role', 'FORBIDDEN')
  if (!UUID.test(input.matchId)) domainError('matchId must be a UUID', 'BAD_USER_INPUT')
  const match = await database.match.findFirst({
    where: {
      id: input.matchId,
      deletionRequestedAt: null,
      ...(actor.role === UserRole.ADMIN
        ? {}
        : { members: { some: { userId: actor.id, role: UserRole.OPERATOR } } }),
    },
    select: { matchTeams: { select: { teamId: true } } },
  })
  if (!match) domainError('Match was not found', 'NOT_FOUND')
  const clear = input.teamIds.length === 0
  const kits = clear
    ? null
    : parseMatchKits({
        by: input.read ? 'shirts' : 'person',
        colors: Object.fromEntries(input.teamIds.map((team, at) => [team, input.colors[at]])),
      })
  const teams = new Set(match.matchTeams.map(entry => entry.teamId))
  if (!clear && (!kits || Object.keys(kits.colors).some(team => !teams.has(team))))
    domainError('兩隊都要有一個顏色', 'BAD_USER_INPUT')
  await database.$executeRaw`
    UPDATE "Match" SET "kitColors" = CAST(${kits ? JSON.stringify(kits) : null} AS jsonb)
    WHERE "id" = CAST(${input.matchId} AS uuid)
    ${input.read ? Prisma.sql`AND ("kitColors" IS NULL OR "kitColors"->>'by' <> 'person')` : Prisma.empty}
  `
  return readMatchKits(database, input.matchId)
}
