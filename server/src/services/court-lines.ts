import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  ArtifactState,
  JobStatus,
  Prisma,
  ProviderArtifactDirection,
  ProviderWorkKind,
  UserRole,
} from '@volleyball-monitoring/db/client'
import { domainError } from '../graphql/errors.js'
import { createProviderJob, providerRequestSha256 } from './provider-jobs.js'

/** From court metres (18 x 9, the far left corner of the picture first) to shares of the picture. */
export type CourtMatrix = number[]
export interface CourtLock {
  /** `null` stands for every recording of the match. */
  captureSessionId: string | null
  /** Holds from this moment of the recording on. */
  fromUs: string
  courtToImage: CourtMatrix
}
export interface CourtLines {
  /** `auto`: the system finds the court. `locked`: it is where a person put it. */
  mode: 'auto' | 'locked'
  /** They stay while the mode is `auto`, to go back to. */
  locks: CourtLock[]
  /** Courts of a still camera that the system found; without one the model looks in every picture. */
  seen: CourtLock[]
}

export const COURT_FIND_RECIPE = 'court-find/single-view-v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TIME = /^\d{1,18}$/
const CORNERS = [
  [0, 0],
  [18, 0],
  [18, 9],
  [0, 9],
] as const

/** Nine numbers that show the whole court in front of the camera, not mirrored. */
export function parseCourtMatrix(value: unknown): CourtMatrix | null {
  if (!Array.isArray(value) || value.length !== 9 || !value.every(Number.isFinite)) return null
  const m = value as number[]
  const corners = CORNERS.map(([x, y]) => {
    const depth = m[6]! * x + m[7]! * y + m[8]!
    return {
      depth,
      x: (m[0]! * x + m[1]! * y + m[2]!) / depth,
      y: (m[3]! * x + m[4]! * y + m[5]!) / depth,
    }
  })
  const area = corners.reduce((sum, corner, index) => {
    const next = corners[(index + 1) % 4]!
    return sum + corner.x * next.y - next.x * corner.y
  }, 0)
  if (corners.some(corner => !(corner.depth > 1e-9)) || !(area > 1e-3)) return null
  return m.map(item => Number(item.toPrecision(12)))
}

export function parseCourtLines(value: unknown): CourtLines {
  const lines = value as Partial<CourtLines> | null | undefined
  const read = (items: unknown) =>
    (Array.isArray(items) ? (items as Partial<CourtLock>[]) : []).flatMap(lock => {
      const courtToImage = parseCourtMatrix(lock?.courtToImage)
      if (!courtToImage || !TIME.test(String(lock.fromUs))) return []
      return [
        {
          captureSessionId: lock.captureSessionId ?? null,
          fromUs: String(lock.fromUs),
          courtToImage,
        },
      ]
    })
  const locks = read(lines?.locks)
  return {
    mode: lines?.mode === 'locked' && locks.length ? 'locked' : 'auto',
    locks,
    seen: read(lines?.seen),
  }
}

/** The court that holds for a moment; `null` leaves it to the model. */
export function courtAt(
  lines: CourtLines,
  captureSessionId: string,
  atUs: bigint,
): CourtMatrix | null {
  const own = (lines.mode === 'locked' ? lines.locks : lines.seen).filter(
    lock =>
      BigInt(lock.fromUs) <= atUs &&
      (lock.captureSessionId === null || lock.captureSessionId === captureSessionId),
  )
  // A lock of this recording was set for a camera that moved; it stands above the general one.
  const best = own.toSorted(
    (left, right) =>
      Number(left.captureSessionId !== null) - Number(right.captureSessionId !== null) ||
      (BigInt(left.fromUs) < BigInt(right.fromUs) ? -1 : 1),
  )
  return best.at(-1)?.courtToImage ?? null
}

/** `from` changes only what comes after it; without it the lock holds for the whole match. */
export function withLock(
  lines: CourtLines,
  courtToImage: CourtMatrix,
  from: { captureSessionId: string; fromUs: string } | null,
): CourtLines {
  const { seen } = lines
  if (!from)
    return { mode: 'locked', locks: [{ captureSessionId: null, fromUs: '0', courtToImage }], seen }
  const kept = lines.locks.filter(
    lock =>
      lock.captureSessionId !== from.captureSessionId || BigInt(lock.fromUs) < BigInt(from.fromUs),
  )
  return { mode: 'locked', locks: [...kept, { ...from, courtToImage }], seen }
}

/* Plain SQL, because this also runs with a database client from before the column. */
export async function readCourtLines(
  database: Pick<PrismaClient, '$queryRaw'>,
  matchId: string,
): Promise<CourtLines> {
  const [row] = await database.$queryRaw<Array<{ courtLines: unknown }>>`
    SELECT "courtLines" FROM "Match" WHERE "id" = CAST(${matchId} AS uuid)
  `
  return parseCourtLines(row?.courtLines)
}

type Actor = { id: string; role: UserRole }
async function requireMatch(database: PrismaClient, actor: Actor, matchId: string, write: boolean) {
  if (!UUID.test(matchId)) domainError('matchId must be a UUID', 'BAD_USER_INPUT')
  if (write && actor.role === UserRole.VIEWER) domainError('Insufficient role', 'FORBIDDEN')
  const match = await database.match.findFirst({
    where: {
      id: matchId,
      deletionRequestedAt: null,
      ...(actor.role === UserRole.ADMIN ? {} : { members: { some: { userId: actor.id } } }),
    },
    select: { id: true },
  })
  if (!match) domainError('Match was not found', 'NOT_FOUND')
}

/** Rallies that were analysed with another court than the one that holds for them now. */
async function outdatedRallies(database: PrismaClient, matchId: string, lines: CourtLines) {
  const rows = await database.$queryRaw<
    Array<{
      id: string
      captureSessionId: string
      startUs: bigint
      court: unknown
      working: boolean
      waiting: boolean
      jobId: string
    }>
  >`
    SELECT r."id", p."captureSessionId", c."actualStartCaptureUs" AS "startUs",
      j."requestPayload" -> 'court' -> 'court_to_image' AS "court",
      j."status" IN ('QUEUED', 'RUNNING') AS "working",
      j."status" = 'QUEUED' AND j."providerInstanceId" IS NULL AS "waiting", j."id"::text AS "jobId"
    FROM "Rally" r
    JOIN "RallySubmission" s ON s."id" = r."activeSubmissionId"
    JOIN "DvrProgram" p ON p."id" = r."dvrProgramId"
    JOIN LATERAL (
      SELECT * FROM "ClipJob" WHERE "submissionId" = s."id" ORDER BY "createdAt" DESC, "id" DESC LIMIT 1
    ) c ON c."status" = 'COMPLETED' AND c."actualStartCaptureUs" IS NOT NULL
    JOIN LATERAL (
      SELECT * FROM "AiJob" WHERE "submissionId" = s."id" ORDER BY "createdAt" DESC, "id" DESC LIMIT 1
    ) a ON true
    JOIN "ProviderJob" j ON j."id"::text = a."providerJobId"
    WHERE r."matchId" = CAST(${matchId} AS uuid)
    ORDER BY c."actualStartCaptureUs"
  `
  const same = (left: CourtMatrix | null, right: unknown) =>
    left === null
      ? !right
      : Array.isArray(right) && left.every((item, at) => Math.abs(item - Number(right[at])) < 1e-9)
  const outdated = rows.filter(
    row => !same(courtAt(lines, row.captureSessionId, row.startUs), row.court),
  )
  return {
    outdated: outdated.filter(row => !row.working).map(row => row.id),
    working: rows.filter(row => row.working).length,
    waiting: outdated.filter(row => row.waiting),
    analysed: rows.map(row => ({
      captureSessionId: row.captureSessionId,
      atUs: String(row.startUs),
    })),
  }
}

/** A rally that still waits for its turn is analysed with the new court at once, not twice. */
async function renewWaiting(
  database: PrismaClient,
  lines: CourtLines,
  waiting: ReadonlyArray<{ jobId: string; captureSessionId: string; startUs: bigint }>,
) {
  const jobs = await database.providerJob.findMany({
    where: { id: { in: waiting.map(row => row.jobId) } },
    select: { id: true, requestPayload: true, requestPayloadHash: true },
  })
  for (const row of waiting) {
    const job = jobs.find(item => item.id === row.jobId)
    if (!job) continue
    const { court: _before, ...request } = job.requestPayload as Record<string, unknown>
    const court = courtAt(lines, row.captureSessionId, row.startUs)
    const renewed = court ? { ...request, court: { court_to_image: court } } : request
    await database.providerJob.updateMany({
      where: {
        id: job.id,
        status: JobStatus.QUEUED,
        providerInstanceId: null,
        requestPayloadHash: job.requestPayloadHash,
      },
      data: {
        requestPayload: renewed as Prisma.InputJsonObject,
        requestPayloadHash: providerRequestSha256(renewed),
      },
    })
  }
}

export async function getCourtLines(database: PrismaClient, actor: Actor, matchId: string) {
  await requireMatch(database, actor, matchId, false)
  const lines = await readCourtLines(database, matchId)
  const { outdated, working, analysed } = await outdatedRallies(database, matchId, lines)
  return { ...lines, outdated: outdated.length, working, analysed }
}

export async function setCourtLines(
  database: PrismaClient,
  actor: Actor,
  input: {
    matchId: string
    mode: string
    courtToImage?: readonly number[] | null | undefined
    captureSessionId?: string | null | undefined
    fromUs?: string | null | undefined
  },
) {
  await requireMatch(database, actor, input.matchId, true)
  const before = await readCourtLines(database, input.matchId)
  let next: CourtLines = { ...before, mode: 'auto' }
  if (input.mode === 'locked') {
    const court = input.courtToImage ? parseCourtMatrix([...input.courtToImage]) : null
    if (input.courtToImage && !court) domainError('這不是一個球場', 'BAD_USER_INPUT')
    if (!court && !before.locks.length) domainError('還沒有球場線', 'BAD_USER_INPUT')
    const { captureSessionId, fromUs } = input
    const from =
      captureSessionId && UUID.test(captureSessionId) && fromUs && TIME.test(fromUs)
        ? { captureSessionId, fromUs }
        : null
    next = court ? withLock(before, court, from) : { ...before, mode: 'locked' }
  } else if (input.mode !== 'auto') domainError('沒有這種模式', 'BAD_USER_INPUT')
  await database.$executeRaw`
    UPDATE "Match" SET "courtLines" = CAST(${JSON.stringify(next)} AS jsonb)
    WHERE "id" = CAST(${input.matchId} AS uuid)
  `
  return getCourtLines(database, actor, input.matchId)
}

/** Analyses every rally again that was analysed with another court. */
export async function rerunCourtLines(
  database: PrismaClient,
  actor: Actor,
  matchId: string,
  retry: (rallyId: string) => Promise<unknown>,
) {
  await requireMatch(database, actor, matchId, true)
  await analyseAgain(database, matchId, retry)
  return getCourtLines(database, actor, matchId)
}

export async function analyseAgain(
  database: PrismaClient,
  matchId: string,
  retry: (rallyId: string) => Promise<unknown>,
) {
  const lines = await readCourtLines(database, matchId)
  const { outdated, waiting } = await outdatedRallies(database, matchId, lines)
  if (waiting.length) await renewWaiting(database, lines, waiting)
  for (const rallyId of outdated)
    await retry(rallyId).catch(error => console.warn('court rerun', rallyId, error))
}

/** Asks the model for the court at one moment. The camera stands still, so near is good enough. */
export async function findCourtLines(
  database: PrismaClient,
  actor: Actor,
  input: { matchId: string; captureSessionId: string; atUs: string },
): Promise<string> {
  await requireMatch(database, actor, input.matchId, true)
  if (!UUID.test(input.captureSessionId) || !TIME.test(input.atUs))
    domainError('時間不對', 'BAD_USER_INPUT')
  const at = BigInt(input.atUs)
  const program = await database.dvrProgram.findFirst({
    where: { captureSessionId: input.captureSessionId, captureSession: { matchId: input.matchId } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  })
  if (!program) domainError('影片還沒準備好', 'BAD_USER_INPUT')
  const where = {
    dvrProgramId: program.id,
    isGap: false,
    readyAt: { not: null },
    // Fresh media is playable from the recorder's disk a little before it is in the storage.
    OR: [{ mediaExtent: { is: null } }, { mediaExtent: { is: { status: 'ARCHIVE_VERIFIED' } } }],
    mediaAsset: {
      is: {
        state: ArtifactState.READY,
        deletedAt: null,
        sha256: { not: null },
        byteLength: { not: null },
      },
    },
  } satisfies Prisma.DvrSegmentWhereInput
  const include = { mediaAsset: true, initAsset: true } as const
  const segment =
    (await database.dvrSegment.findFirst({
      where: { ...where, captureStartUs: { lte: at } },
      orderBy: { captureStartUs: 'desc' },
      include,
    })) ??
    (await database.dvrSegment.findFirst({ where, orderBy: { captureStartUs: 'asc' }, include }))
  if (!segment?.mediaAsset) domainError('影片還沒準備好', 'BAD_USER_INPUT')
  const { captureStartUs: start, captureEndUs: end } = segment
  const moment = at < start ? start : at >= end ? end - 1n : at
  return createCourtSearch(database, {
    matchId: input.matchId,
    captureSessionId: input.captureSessionId,
    dvrProgramId: program.id,
    recipe: COURT_FIND_RECIPE,
    idempotencyKey: `court-find:${randomUUID()}`,
    from: moment,
    to: moment + 1n,
    segments: [segment],
  })
}

type StoredAsset = Prisma.MediaAssetGetPayload<object>
/** Asks the engine where the court is; the media is what it looks at. */
export async function createCourtSearch(
  database: PrismaClient,
  input: {
    matchId: string
    captureSessionId: string
    dvrProgramId: string
    recipe: string
    idempotencyKey: string
    from: bigint
    to: bigint
    segments: ReadonlyArray<{
      captureStartUs: bigint
      captureEndUs: bigint
      mediaAsset: StoredAsset | null
      initAsset: StoredAsset | null
    }>
  },
): Promise<string> {
  const inputs = new Map<string, { id: string; kind: string; asset: StoredAsset }>()
  const attach = (kind: string, asset: StoredAsset) => {
    const known = inputs.get(asset.id) ?? { id: randomUUID(), kind, asset }
    inputs.set(asset.id, known)
    return known.id
  }
  const segments = input.segments.map(({ captureStartUs, captureEndUs, ...segment }, ordinal) => ({
    ordinal,
    media_artifact_id: attach('DVR_MEDIA_SEGMENT', segment.mediaAsset!),
    init_artifact_id:
      segment.initAsset?.sha256 && segment.initAsset.byteLength !== null
        ? attach('DVR_INIT_SEGMENT', segment.initAsset)
        : null,
    capture_start_us: captureStartUs.toString(),
    capture_end_us: captureEndUs.toString(),
  }))
  return database.$transaction(async tx => {
    const { job } = await createProviderJob(tx as PrismaClient, {
      workKind: ProviderWorkKind.RALLY_SCAN,
      requestSchemaVersion: '1.0.0',
      resultSchemaVersion: '1.0.0',
      idempotencyKey: input.idempotencyKey,
      maxAttempts: 2,
      request: {
        scan_run_id: randomUUID(),
        match_id: input.matchId,
        capture_session_id: input.captureSessionId,
        dvr_program_id: input.dvrProgramId,
        recipe_namespace: input.recipe,
        core_start_us: input.from.toString(),
        core_end_us: input.to.toString(),
        segments,
      },
    })
    await tx.providerJobArtifact.createMany({
      data: [...inputs.values()].map(({ id, kind, asset }, ordinal) => ({
        id,
        providerJobId: job.id,
        mediaAssetId: asset.id,
        direction: ProviderArtifactDirection.INPUT,
        artifactKind: kind,
        ordinal,
        required: true,
        schemaVersion: asset.internalSchemaVersion ?? '1.0.0',
        sha256: asset.sha256!,
        byteLength: asset.byteLength!,
        contentType: asset.contentType,
      })),
    })
    return job.id
  })
}

export interface CourtSearch {
  state: 'working' | 'found' | 'none' | 'failed'
  courtToImage: CourtMatrix | null
}
export async function readCourtSearch(
  database: PrismaClient,
  actor: Actor,
  input: { matchId: string; jobId: string },
  readJson: (asset: { bucket: string; objectKey: string }) => Promise<unknown>,
): Promise<CourtSearch> {
  await requireMatch(database, actor, input.matchId, false)
  if (!UUID.test(input.jobId)) domainError('找不到', 'NOT_FOUND')
  const job = await database.providerJob.findFirst({
    where: {
      id: input.jobId,
      workKind: ProviderWorkKind.RALLY_SCAN,
      requestPayload: { path: ['match_id'], equals: input.matchId },
      idempotencyKey: { startsWith: 'court-find:' },
    },
    select: {
      status: true,
      artifacts: {
        where: { direction: ProviderArtifactDirection.OUTPUT },
        select: { mediaAsset: { select: { bucket: true, objectKey: true } } },
      },
    },
  })
  if (!job) domainError('找不到', 'NOT_FOUND')
  if (job.status === JobStatus.QUEUED || job.status === JobStatus.RUNNING)
    return { state: 'working', courtToImage: null }
  const asset = job.artifacts[0]?.mediaAsset
  if (job.status !== JobStatus.COMPLETED || !asset) return { state: 'failed', courtToImage: null }
  const result = (await readJson(asset)) as { court_to_image?: unknown } | null
  const courtToImage = parseCourtMatrix(result?.court_to_image)
  return { state: courtToImage ? 'found' : 'none', courtToImage }
}
