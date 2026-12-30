/**
 * Finds the court of a camera that stands still without anybody: every few minutes of a recording
 * are shown to the engine, which sees the empty hall in them. What it finds holds like a court that
 * a person locked, and a person's lock always stands above it.
 */
import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  CaptureStatus,
  JobStatus,
  ProviderArtifactDirection,
} from '@volleyball-monitoring/db/client'
import { retryProcessing } from './capture-processing.js'
import {
  analyseAgain,
  createCourtSearch,
  parseCourtMatrix,
  readCourtLines,
  type CourtLines,
  type CourtMatrix,
} from './court-lines.js'
import { automaticIdentity, readySegments, SEGMENT_SELECT, startRallyScan } from './rally-scan.js'

export const HALL_RECIPE = 'court-find/empty-hall-v1'
const KEY = 'court-hall:'
const SECOND_US = 1_000_000n
/** So much film shows every part of the floor without a player on it. */
export const LOOK_US = 180n * SECOND_US
/** A camera that was found once is looked at again now and then: somebody may move it. */
export const LOOK_AGAIN_US = 600n * SECOND_US
const PICTURES = 40
/** Corners farther apart than this, in shares of the picture, are another place of the camera. */
const MOVED = 0.02
/** A recording that ended longer ago keeps what it has. */
const JUST_ENDED_MS = 60 * 60_000
const ENDED = new Set<CaptureStatus>([CaptureStatus.FINISHED, CaptureStatus.FAILED])

export interface HallLook {
  from: bigint
  to: bigint
}

/** The next stretch of film to show, or null while there is nothing new to ask. */
export function nextLook(
  last: (HallLook & { found: boolean }) | null,
  until: bigint,
): HallLook | null {
  const from = last === null ? 0n : last.found ? last.to + LOOK_AGAIN_US : last.to
  return until >= from + LOOK_US ? { from, to: from + LOOK_US } : null
}

const corners = (court: CourtMatrix) =>
  [
    [0, 0],
    [18, 0],
    [18, 9],
    [0, 9],
  ].map(([x, y]) => {
    const depth = court[6]! * x! + court[7]! * y! + court[8]!
    return [
      (court[0]! * x! + court[1]! * y! + court[2]!) / depth,
      (court[3]! * x! + court[4]! * y! + court[5]!) / depth,
    ] as const
  })

/** Adds a court that was found; null when it is the one that is known already. */
export function withSeen(
  lines: CourtLines,
  courtToImage: CourtMatrix,
  captureSessionId: string,
  from: bigint,
): CourtLines | null {
  const own = lines.seen.filter(item => item.captureSessionId === captureSessionId)
  const before = own.at(-1)
  if (before) {
    const now = corners(courtToImage)
    const away = corners(before.courtToImage).map(([x, y], index) =>
      Math.hypot(x - now[index]![0], y - now[index]![1]),
    )
    if (Math.max(...away) <= MOVED) return null
  }
  // The first one holds from the beginning: the camera stood there before anybody asked.
  const fromUs = before ? from.toString() : '0'
  return { ...lines, seen: [...lines.seen, { captureSessionId, fromUs, courtToImage }] }
}

type ReadJson = (asset: { bucket: string; objectKey: string }) => Promise<unknown>

/** One step for every recording that is running or has just ended. Returns the matches it changed. */
export async function findHallCourts(deps: {
  database: PrismaClient
  readAnalysisDomain: ReadJson
  onError(error: unknown, matchId: string | null): void
}): Promise<string[]> {
  const { database } = deps
  const captures = await database.captureSession.findMany({
    where: {
      autoScan: true,
      match: { deletionRequestedAt: null },
      OR: [
        { status: { notIn: [...ENDED] } },
        { endedAt: { gte: new Date(Date.now() - JUST_ENDED_MS) } },
      ],
      programs: { some: { segments: { some: { readyAt: { not: null } } } } },
    },
    select: {
      id: true,
      matchId: true,
      programs: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { id: true } },
    },
  })
  const changed: string[] = []
  for (const capture of captures)
    try {
      if (await advance(database, capture, deps.readAnalysisDomain)) changed.push(capture.matchId)
    } catch (error) {
      deps.onError(error, capture.matchId)
    }
  return changed
}

async function advance(
  database: PrismaClient,
  capture: { id: string; matchId: string; programs: Array<{ id: string }> },
  readJson: ReadJson,
): Promise<boolean> {
  const lines = await readCourtLines(database, capture.matchId)
  if (lines.mode === 'locked') return false
  const last = await database.providerJob.findFirst({
    where: { idempotencyKey: { startsWith: `${KEY}${capture.id}:` } },
    orderBy: { createdAt: 'desc' },
    select: {
      status: true,
      requestPayload: true,
      artifacts: {
        where: { direction: ProviderArtifactDirection.OUTPUT },
        select: { mediaAsset: { select: { bucket: true, objectKey: true } } },
      },
    },
  })
  if (last?.status === JobStatus.QUEUED || last?.status === JobStatus.RUNNING) return false
  const asset = last?.status === JobStatus.COMPLETED ? last.artifacts[0]?.mediaAsset : null
  const request = last?.requestPayload as { core_start_us: string; core_end_us: string } | undefined
  const answer = asset ? ((await readJson(asset)) as { court_to_image?: unknown } | null) : null
  const court = parseCourtMatrix(answer?.court_to_image)
  const look = request && {
    from: BigInt(request.core_start_us),
    to: BigInt(request.core_end_us),
    found: court !== null,
  }
  if (look && court) {
    const next = withSeen(lines, court, capture.id, look.from)
    if (next) return use(database, capture, next)
  }
  const dvrProgramId = capture.programs[0]!.id
  const newest = await database.dvrSegment.findFirst({
    where: readySegments(dvrProgramId),
    orderBy: { captureStartUs: 'desc' },
    select: { captureEndUs: true },
  })
  const next = newest && nextLook(look ?? null, newest.captureEndUs)
  if (!next) return false
  const segments = await database.dvrSegment.findMany({
    where: {
      ...readySegments(dvrProgramId),
      captureStartUs: { gte: next.from, lt: next.to },
    },
    orderBy: { captureStartUs: 'asc' },
    select: SEGMENT_SELECT,
  })
  const step = Math.max(1, segments.length / PICTURES)
  const shown = segments.filter(
    (_, index) => Math.floor(index / step) !== Math.floor((index - 1) / step),
  )
  if (!shown.length) return false
  await createCourtSearch(database, {
    matchId: capture.matchId,
    captureSessionId: capture.id,
    dvrProgramId,
    recipe: HALL_RECIPE,
    idempotencyKey: `${KEY}${capture.id}:${randomUUID()}`,
    ...next,
    segments: shown,
  })
  return false
}

/** What was looked for and analysed without the court is done again with it. */
async function use(
  database: PrismaClient,
  capture: { id: string; matchId: string },
  lines: CourtLines,
): Promise<boolean> {
  const first = lines.seen.filter(item => item.captureSessionId === capture.id).length === 1
  // Somebody may lock a court at the same moment; only what the system saw is written.
  await database.$executeRaw`
    UPDATE "Match" SET "courtLines" =
      COALESCE("courtLines", '{"mode":"auto","locks":[]}'::jsonb)
      || jsonb_build_object('seen', CAST(${JSON.stringify(lines.seen)} AS jsonb))
    WHERE "id" = CAST(${capture.matchId} AS uuid)
  `
  const identity = await automaticIdentity(database, capture.matchId)
  if (!identity) return true
  const actor = { id: identity.requestedByUserId, role: identity.automaticRole }
  await analyseAgain(database, capture.matchId, rallyId =>
    retryProcessing(database, actor, rallyId, ''),
  )
  // Rallies that are there already are not marked twice.
  if (first)
    await startRallyScan(database, actor, {
      matchId: capture.matchId,
      captureSessionId: capture.id,
      automaticDeviceSessionId: identity.automaticDeviceSessionId,
    })
  return true
}
