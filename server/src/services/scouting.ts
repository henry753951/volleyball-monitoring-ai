import type { PrismaClient } from '@volleyball-monitoring/db'
import { Prisma, UserRole } from '@volleyball-monitoring/db/client'
import { z } from 'zod'
import type { AuthenticatedUser } from '../graphql/context.js'
import { domainError } from '../graphql/errors.js'

const id = z.guid().toLowerCase()
const text = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .refine(s => !s.includes('\0'))
    .transform(s => s || null)
    .nullable()
const label = text(100)
const player = id.nullable()
const flag = z.boolean().nullable()

// An omitted field follows the analysis. An explicit null means the observer cannot tell.
const noteSchema = z
  .strictObject({
    teamId: id,
    hasReception: flag,
    receiverId: player,
    quality: label,
    receiveType: label,
    rotation: label,
    occurrence: label,
    lineup: z.array(player).length(6),
    organization: z.enum(['normal', 'repair']).nullable(),
    hasSet: flag,
    setterId: player,
    targetId: player,
    hasAttack: flag,
    attackerId: player,
    attackPosition: label,
    attackType: label,
    landing: label,
    result: label,
    ruleVersion: label,
    notes: text(1000),
  })
  .partial()

type Input = {
  matchId: string
  rallyId: string
  teamId: string
  expectedVersion: number
  note: unknown
}
type Stored = {
  rallyId: string
  teamId: string
  version: number
  note: Prisma.JsonValue
  updatedAt: Date
}
const wire = (matchId: string, row: Stored) => ({
  ...row,
  matchId,
  updatedAt: row.updatedAt.toISOString(),
})

export function parseScoutingNote(value: unknown, teamId: string) {
  const parsed = noteSchema.safeParse(value)
  if (!parsed.success) domainError('請確認情蒐欄位、文字長度與六人陣容', 'BAD_USER_INPUT')
  const note = parsed.data
  if (note.teamId && note.teamId !== teamId) domainError('接發隊伍不一致', 'BAD_USER_INPUT')
  const lineup = note.lineup?.filter(x => x !== null) ?? []
  if (new Set(lineup).size !== lineup.length) domainError('陣容中有重複球員', 'BAD_USER_INPUT')
  const players = new Set(
    [note.receiverId, note.setterId, note.targetId, note.attackerId, ...lineup].filter(
      x => x != null,
    ),
  )
  return { note, players: [...players] }
}

async function access(
  database: Prisma.TransactionClient,
  actor: AuthenticatedUser,
  matchId: string,
) {
  if (!id.safeParse(matchId).success) domainError('比賽編號無效', 'BAD_USER_INPUT')
  const match = await database.match.findFirst({
    where: { id: matchId, deletionRequestedAt: null },
    select: { members: { where: { userId: actor.id }, select: { role: true } } },
  })
  const membership = match?.members[0]
  const admin = actor.role === UserRole.ADMIN
  if (!match || (!admin && !membership)) domainError('找不到比賽', 'NOT_FOUND')
  return admin || (actor.role !== UserRole.VIEWER && membership?.role !== UserRole.VIEWER)
}

export async function scoutingNotes(
  database: PrismaClient,
  actor: AuthenticatedUser,
  matchId: string,
) {
  const canEdit = await access(database, actor, matchId)
  const rows = await database.$queryRaw<Stored[]>`
    SELECT s."rallyId",s."teamId",s."note",s."version",s."updatedAt"
    FROM "RallyScouting" s JOIN "Rally" r ON r.id = s."rallyId"
    WHERE r."matchId" = ${matchId}::uuid AND r."voidedAt" IS NULL AND r."activeSubmissionId" IS NOT NULL
    ORDER BY r."displaySetNumber", r."displayOrdinal", r.id`
  return { canEdit, items: rows.map(row => wire(matchId, row)) }
}

export async function saveScoutingNote(
  database: PrismaClient,
  actor: AuthenticatedUser,
  input: Input,
) {
  const { matchId, rallyId, expectedVersion } = input
  if (
    !id.safeParse(rallyId).success ||
    !id.safeParse(input.teamId).success ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= 2147483647
  )
    domainError('回合、隊伍或版本無效', 'BAD_USER_INPUT')
  const teamId = input.teamId.toLowerCase()
  const { note, players } = parseScoutingNote(input.note, teamId)
  return database.$transaction(async tx => {
    if (!(await access(tx, actor, matchId))) domainError('沒有編輯情蒐的權限', 'FORBIDDEN')
    const rally = await tx.rally.findFirst({
      where: {
        id: rallyId,
        matchId,
        voidedAt: null,
        activeSubmissionId: { not: null },
        match: { matchTeams: { some: { teamId } } },
      },
      select: { id: true },
    })
    if (!rally) domainError('找不到這場比賽的回合或隊伍', 'NOT_FOUND')
    if (
      players.length &&
      (await tx.matchRosterEntry.count({ where: { matchId, teamId, id: { in: players } } })) !==
        players.length
    )
      domainError('球員不在這場比賽的接發隊名單', 'BAD_USER_INPUT')

    // Compare and write in a single SQL statement. A stale nonzero version must never insert.
    const data = JSON.stringify(note)
    const change =
      expectedVersion === 0
        ? Prisma.sql`INSERT INTO "RallyScouting" ("rallyId","teamId","note","updatedByUserId")
          VALUES (${rallyId}::uuid,${teamId}::uuid,${data}::jsonb,${actor.id}::uuid)
          ON CONFLICT ("rallyId") DO NOTHING`
        : Prisma.sql`UPDATE "RallyScouting" SET "teamId"=${teamId}::uuid, "note"=${data}::jsonb,
          "updatedByUserId"=${actor.id}::uuid, "updatedAt"=CURRENT_TIMESTAMP, "version"="version"+1
          WHERE "rallyId"=${rallyId}::uuid AND "version"=${expectedVersion}`
    const [row] = await tx.$queryRaw<
      Stored[]
    >`${change} RETURNING "rallyId","teamId","version","note","updatedAt"`
    if (!row) domainError('這球已被更新，請重新載入後再儲存', 'CONFLICT')
    return wire(matchId, row)
  })
}
