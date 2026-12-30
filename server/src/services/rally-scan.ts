import { createHash, randomUUID } from 'node:crypto'
import type { AnnotationCommand, PlaybackWindowDescriptor } from '@volleyball-monitoring/contracts'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  ArtifactState,
  CaptureStatus,
  JobStatus,
  Prisma,
  ProviderArtifactDirection,
  ProviderWorkKind,
  RallyProposalStatus,
  UserRole,
} from '@volleyball-monitoring/db/client'
import { GraphQLError } from 'graphql'
import type { AnnotationIdentity } from '../domain/annotation/room.js'
import type { AnnotationCommandService } from './annotation-command.js'
import { courtAt, readCourtLines } from './court-lines.js'
import { newProviderCallbackCredential, providerRequestSha256 } from './provider-jobs.js'

export const RALLY_SCAN_RECIPE = 'rally-scan/player-ball-temporal-v1'
/** A core range is reported once; the overlap only supplies temporal context to the model. */
const CORE_US = 300_000_000n
const CONTEXT_US = 45_000_000n
const MAX_SEGMENTS_PER_CHUNK = 512
const ACTIVE = [JobStatus.QUEUED, JobStatus.RUNNING]
/** Streams that show what happens now; a film from the web is not one. */
const LIVE_SOURCES = ['rtmp', 'youtube_live']
const EDITOR_ROLES = [UserRole.ADMIN, UserRole.OPERATOR, UserRole.ANNOTATOR]

export type RallyScanIdentity = { id: string; role: UserRole }

export interface ScanSegment {
  id: string
  captureStartUs: bigint
  captureEndUs: bigint
}

export interface ScanChunk<T extends ScanSegment> {
  coreStartUs: bigint
  coreEndUs: bigint
  segments: T[]
}

function fail(message: string, code: string): never {
  throw new GraphQLError(message, { extensions: { code } })
}

/**
 * Core ranges tile the program exactly once, so a rally centred on a boundary has one owner.
 * Ranges without media (source gaps) are skipped.
 */
export function planRallyScanChunks<T extends ScanSegment>(segments: readonly T[]): ScanChunk<T>[] {
  const ordered = [...segments].sort((a, b) => (a.captureStartUs < b.captureStartUs ? -1 : 1))
  const first = ordered[0]
  if (!first) return []
  const endUs = ordered.reduce((end, s) => (s.captureEndUs > end ? s.captureEndUs : end), 0n)
  const chunks: ScanChunk<T>[] = []
  for (let start = first.captureStartUs; start < endUs; start += CORE_US) {
    const end = start + CORE_US < endUs ? start + CORE_US : endUs
    if (!ordered.some(s => s.captureStartUs < end && s.captureEndUs > start)) continue
    const from = start - CONTEXT_US
    const to = end + CONTEXT_US
    const covered = ordered.filter(s => s.captureStartUs < to && s.captureEndUs > from)
    if (covered.length > MAX_SEGMENTS_PER_CHUNK)
      throw new RangeError('rally scan chunk exceeds the segment limit')
    chunks.push({ coreStartUs: start, coreEndUs: end, segments: covered })
  }
  return chunks
}

/** Stable v5-shaped identifiers make accepting a proposal safe to retry. */
export function proposalUuid(proposalId: string, purpose: string): string {
  const hex = createHash('sha256').update(`rally-proposal:${proposalId}:${purpose}`).digest('hex')
  const variant = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function overlaps(
  left: { startUs: bigint; endUs: bigint },
  right: { startUs: bigint; endUs: bigint },
): boolean {
  return left.startUs < right.endUs && left.endUs > right.startUs
}

async function requireEditableMatch(
  database: PrismaClient | Prisma.TransactionClient,
  matchId: string,
  identity: RallyScanIdentity,
) {
  const match = await database.match.findFirst({
    where: {
      id: matchId,
      deletionRequestedAt: null,
      ...(identity.role === UserRole.ADMIN
        ? {}
        : { members: { some: { role: { in: EDITOR_ROLES }, userId: identity.id } } }),
    },
    select: { id: true },
  })
  if (!match) fail('找不到比賽，或沒有標記權限', 'NOT_FOUND')
}

export const SEGMENT_SELECT = {
  id: true,
  captureStartUs: true,
  captureEndUs: true,
  readyAt: true,
  mediaAsset: true,
  initAsset: true,
} satisfies Prisma.DvrSegmentSelect
type ScanMedia = Prisma.DvrSegmentGetPayload<{ select: typeof SEGMENT_SELECT }>

export const readySegments = (dvrProgramId: string) =>
  ({
    dvrProgramId,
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
  }) satisfies Prisma.DvrSegmentWhereInput

async function createScanChunk(
  tx: Prisma.TransactionClient,
  input: {
    scanRunId: string
    matchId: string
    captureSessionId: string
    dvrProgramId: string
    ordinal: number
    chunk: ScanChunk<ScanMedia>
    closed?: boolean
    final?: boolean
  },
) {
  const { chunk, ordinal } = input
  const providerJobId = randomUUID()
  const artifacts: Prisma.ProviderJobArtifactCreateManyInput[] = []
  const artifactIds = new Map<string, string>()
  const attach = (
    asset: NonNullable<ScanMedia['mediaAsset']>,
    artifactKind: 'DVR_INIT_SEGMENT' | 'DVR_MEDIA_SEGMENT',
  ) => {
    const existing = artifactIds.get(asset.id)
    if (existing) return existing
    const id = randomUUID()
    artifactIds.set(asset.id, id)
    artifacts.push({
      id,
      providerJobId,
      mediaAssetId: asset.id,
      direction: ProviderArtifactDirection.INPUT,
      artifactKind,
      ordinal: artifacts.length,
      required: true,
      schemaVersion: asset.internalSchemaVersion ?? '1.0.0',
      sha256: asset.sha256!,
      byteLength: asset.byteLength!,
      contentType: asset.contentType,
    })
    return id
  }
  const court = courtAt(
    await readCourtLines(tx, input.matchId),
    input.captureSessionId,
    chunk.coreEndUs,
  )
  const request = {
    schema_version: '1.0.0',
    provider_job_id: providerJobId,
    scan_run_id: input.scanRunId,
    match_id: input.matchId,
    capture_session_id: input.captureSessionId,
    dvr_program_id: input.dvrProgramId,
    recipe_namespace: RALLY_SCAN_RECIPE,
    core_start_us: chunk.coreStartUs.toString(),
    core_end_us: chunk.coreEndUs.toString(),
    ...(court ? { court: { court_to_image: court } } : {}),
    segments: chunk.segments.map((segment, index) => ({
      ordinal: index,
      media_artifact_id: attach(segment.mediaAsset!, 'DVR_MEDIA_SEGMENT'),
      init_artifact_id:
        segment.initAsset?.sha256 && segment.initAsset.byteLength !== null
          ? attach(segment.initAsset, 'DVR_INIT_SEGMENT')
          : null,
      capture_start_us: segment.captureStartUs.toString(),
      capture_end_us: segment.captureEndUs.toString(),
    })),
  }
  const credential = newProviderCallbackCredential()
  await tx.providerJob.create({
    data: {
      id: providerJobId,
      workKind: ProviderWorkKind.RALLY_SCAN,
      idempotencyKey: `rally-scan:${input.scanRunId}:${ordinal}`,
      requestSchemaVersion: '1.0.0',
      resultSchemaVersion: '1.0.0',
      requestPayload: request as Prisma.InputJsonValue,
      requestPayloadHash: providerRequestSha256(request),
      callbackTokenHash: credential.tokenHash,
      callbackTokenExpiresAt: credential.expiresAt,
      stage: 'rally_scan_queued',
    },
  })
  await tx.providerJobArtifact.createMany({ data: artifacts })
  await tx.rallyScanChunk.create({
    data: {
      scanRunId: input.scanRunId,
      ordinal,
      coreStartUs: chunk.coreStartUs,
      coreEndUs: chunk.coreEndUs,
      providerJobId,
      closed: input.closed ?? true,
      final: input.final ?? false,
    },
  })
}

export async function startRallyScan(
  database: PrismaClient,
  identity: RallyScanIdentity,
  input: {
    matchId: string
    captureSessionId: string
    /** Set for a fully automatic run: every rally found is marked and submitted in this session. */
    automaticDeviceSessionId?: string | null
  },
) {
  await requireEditableMatch(database, input.matchId, identity)
  const program = await database.dvrProgram.findFirst({
    where: { captureSessionId: input.captureSessionId, captureSession: { matchId: input.matchId } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, captureSessionId: true },
  })
  if (!program) fail('影片尚未準備好，無法掃描', 'BAD_USER_INPUT')
  const segments = await database.dvrSegment.findMany({
    where: readySegments(program.id),
    orderBy: { captureStartUs: 'asc' },
    select: SEGMENT_SELECT,
  })
  const chunks = planRallyScanChunks(segments)
  if (chunks.length === 0) fail('影片尚未準備好，無法掃描', 'BAD_USER_INPUT')

  return database.$transaction(
    async tx => {
      // Serialize concurrent clicks so one program never has two active scans.
      await tx.$queryRaw`SELECT "id" FROM "DvrProgram" WHERE "id" = ${program.id}::uuid FOR UPDATE`
      const active = await tx.rallyScanRun.findFirst({
        where: { dvrProgramId: program.id, live: false, status: { in: ACTIVE } },
        select: { id: true },
      })
      if (active) return active.id
      const run = await tx.rallyScanRun.create({
        data: {
          matchId: input.matchId,
          dvrProgramId: program.id,
          requestedByUserId: identity.id,
          automaticDeviceSessionId: input.automaticDeviceSessionId ?? null,
          automaticRole: input.automaticDeviceSessionId ? identity.role : null,
          recipeNamespace: RALLY_SCAN_RECIPE,
          startUs: chunks[0]!.coreStartUs,
          endUs: chunks.at(-1)!.coreEndUs,
        },
      })
      for (const [ordinal, chunk] of chunks.entries())
        await createScanChunk(tx, {
          scanRunId: run.id,
          matchId: input.matchId,
          captureSessionId: program.captureSessionId,
          dvrProgramId: program.id,
          ordinal,
          chunk,
        })
      return run.id
    },
    { timeout: 30_000 },
  )
}

export async function cancelRallyScan(
  database: PrismaClient,
  identity: RallyScanIdentity,
  scanRunId: string,
) {
  const run = await database.rallyScanRun.findUnique({
    where: { id: scanRunId },
    select: { matchId: true },
  })
  if (!run) fail('找不到掃描工作', 'NOT_FOUND')
  await requireEditableMatch(database, run.matchId, identity)
  const now = new Date()
  await database.$transaction(async tx => {
    const cancelled = await tx.rallyScanRun.updateMany({
      where: { id: scanRunId, status: { in: ACTIVE } },
      data: { status: JobStatus.CANCELLED, completedAt: now },
    })
    if (cancelled.count === 0) return
    await tx.providerJob.updateMany({
      where: { rallyScanChunk: { is: { scanRunId } }, status: { in: ACTIVE } },
      data: { status: JobStatus.CANCELLED, cancelRequestedAt: now, completedAt: now },
    })
  })
  return true
}

/** Current rally spans in one capture; drafts win over their last submission. */
async function existingRallySpans(database: PrismaClient, dvrProgramId: string) {
  const program = await database.dvrProgram.findUniqueOrThrow({
    where: { id: dvrProgramId },
    select: { captureSessionId: true },
  })
  const boundary = { select: { captureTimeUs: true }, orderBy: { captureTimeUs: 'asc' as const } }
  const rallies = await database.rally.findMany({
    where: { voidedAt: null, program: { captureSessionId: program.captureSessionId } },
    select: {
      boundaries: boundary,
      keyPoints: { ...boundary, where: { deletedAt: null } },
      activeSubmission: { select: { boundaries: boundary } },
    },
  })
  return rallies.flatMap(rally => {
    const points = [
      ...rally.boundaries,
      ...rally.keyPoints,
      ...(rally.boundaries.length ? [] : (rally.activeSubmission?.boundaries ?? [])),
    ].map(point => point.captureTimeUs)
    if (points.length === 0) return []
    const startUs = points.reduce((a, b) => (a < b ? a : b))
    const endUs = points.reduce((a, b) => (a > b ? a : b))
    return [{ startUs, endUs: endUs > startUs ? endUs : startUs + 1n }]
  })
}

export async function getRallyScan(
  database: PrismaClient,
  identity: RallyScanIdentity,
  input: { matchId: string; captureSessionId: string },
) {
  await requireEditableMatch(database, input.matchId, identity)
  const run = await database.rallyScanRun.findFirst({
    where: { matchId: input.matchId, dvrProgram: { captureSessionId: input.captureSessionId } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: {
      dvrProgram: { select: { captureSession: { select: { autoScan: true } } } },
      chunks: {
        select: { materializedAt: true, providerJob: { select: { progress: true, status: true } } },
      },
      proposals: { orderBy: { startUs: 'asc' } },
    },
  })
  if (!run) return null
  const spans = await existingRallySpans(database, run.dvrProgramId)
  const done = run.chunks.reduce(
    (sum, chunk) =>
      sum +
      (chunk.materializedAt
        ? 1
        : chunk.providerJob.status === JobStatus.RUNNING
          ? Math.min(0.99, Math.max(0, chunk.providerJob.progress ?? 0))
          : 0),
    0,
  )
  return {
    scan_run_id: run.id,
    status: run.status,
    live: run.live,
    following: run.live && run.dvrProgram.captureSession.autoScan,
    /** Start of the rally that is being played where the AI looks now. */
    open_start_us: run.openStartUs?.toString() ?? null,
    found: run.proposals.map(p => ({
      start_us: p.startUs.toString(),
      end_us: p.endUs.toString(),
    })),
    progress: run.chunks.length ? done / run.chunks.length : 0,
    error_message: run.errorMessage,
    automatic: run.automaticDeviceSessionId !== null,
    start_us: run.startUs.toString(),
    end_us: run.endUs.toString(),
    created_at: run.createdAt.toISOString(),
    completed_at: run.completedAt?.toISOString() ?? null,
    accepted_count: run.proposals.filter(p => p.status === RallyProposalStatus.ACCEPTED).length,
    dismissed_count: run.proposals.filter(p => p.status === RallyProposalStatus.DISMISSED).length,
    // A rally somebody already marked by hand is never proposed again.
    proposals: run.proposals
      .filter(p => p.status === RallyProposalStatus.PENDING && !spans.some(s => overlaps(p, s)))
      .map(p => ({
        proposal_id: p.id,
        start_us: p.startUs.toString(),
        end_us: p.endUs.toString(),
        confidence: p.confidencePermille / 1000,
      })),
  }
}

export interface AcceptRallyProposalDependencies {
  annotation: Pick<AnnotationCommandService, 'apply'>
  createPlaybackWindow: (
    captureSessionId: string,
    captureTimeUs: bigint,
    identity: RallyScanIdentity,
  ) => Promise<PlaybackWindowDescriptor>
}

function boundaryCommand(
  deps: AcceptRallyProposalDependencies,
  input: {
    kind: 'START_RALLY' | 'END_RALLY'
    window: PlaybackWindowDescriptor
    commandId: string
    rallyId: string
    roomId: string
    baseRevision: string
    identity: AnnotationIdentity
  },
) {
  const { window } = input
  const command: AnnotationCommand = {
    schema_version: '3.0.0',
    command_id: input.commandId,
    room_id: input.roomId,
    base_revision: input.baseRevision,
    rally_id: input.rallyId,
    kind: input.kind,
    payload: {
      playback_cursor: {
        playback_window_id: window.playback_window_id,
        mapping_version: window.mapping_version,
        player_media_time_us: window.target_player_media_time_us,
        observation_source: 'current_time_fallback',
        presented_frames: null,
        seek_generation: 0,
        cursor_status: 'ready',
      },
    },
  }
  return deps.annotation.apply(command, input.identity)
}

/** Commands are idempotent by id, so a short database hiccup is worth two more tries. */
async function persistently<T>(work: () => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1)
    try {
      return await work()
    } catch (error) {
      if (attempt >= tries) throw error
      await new Promise(resolve => setTimeout(resolve, 300 * attempt))
    }
}

/**
 * Accepting replays the operator's two Z commands. The annotation service keeps authority over
 * frame resolution, overlap, ownership and revisions; nothing is submitted.
 */
export async function acceptRallyProposals(
  database: PrismaClient,
  deps: AcceptRallyProposalDependencies,
  identity: AnnotationIdentity,
  proposalIds: readonly string[],
) {
  if (proposalIds.length === 0 || proposalIds.length > 100)
    fail('一次可接受 1 到 100 個回合建議', 'BAD_USER_INPUT')
  const proposals = await database.rallyProposal.findMany({
    where: { id: { in: [...new Set(proposalIds)] } },
    orderBy: { startUs: 'asc' },
    include: { scanRun: { include: { dvrProgram: { select: { captureSessionId: true } } } } },
  })
  for (const matchId of new Set(proposals.map(p => p.scanRun.matchId)))
    await requireEditableMatch(database, matchId, { id: identity.userId, role: identity.role })
  const results: Array<{
    proposal_id: string
    rally_id: string | null
    accepted: boolean
    message: string | null
    /** Nothing was decided: asking again later can work. */
    retryable?: boolean
  }> = []
  for (const proposal of proposals) {
    const rallyId = proposalUuid(proposal.id, 'rally')
    if (proposal.status === RallyProposalStatus.ACCEPTED) {
      results.push({
        proposal_id: proposal.id,
        rally_id: proposal.acceptedRallyId,
        accepted: true,
        message: null,
      })
      continue
    }
    const captureSessionId = proposal.scanRun.dvrProgram.captureSessionId
    const shared = {
      rallyId,
      roomId: `match:${proposal.scanRun.matchId}:capture:${captureSessionId}`,
      identity,
    }
    const reject = (message: string, retryable = false) =>
      results.push({
        proposal_id: proposal.id,
        rally_id: null,
        accepted: false,
        message,
        retryable,
      })
    // A restart may have come between the commands. Sent again with a new window they are not the
    // same commands any more, so only what is still missing is sent.
    const begun = await database.rally.findFirst({
      where: { id: rallyId, voidedAt: null },
      select: { annotationRevision: true, boundaries: { select: { kind: true } } },
    })
    const finished = begun?.boundaries.some(boundary => boundary.kind === 'END') ?? false
    let openRevision = begun?.annotationRevision.toString() ?? null
    const voidOpenRally = async (revision: string) => {
      await deps.annotation.apply(
        {
          schema_version: '2.0.0',
          command_id: proposalUuid(proposal.id, 'void'),
          room_id: shared.roomId,
          base_revision: revision,
          rally_id: rallyId,
          kind: 'VOID_RALLY',
          payload: { reason: 'AI 回合建議的結束點無法建立' },
        },
        identity,
      )
    }
    if (!finished)
      try {
        // Resolve both ends first so missing media cannot leave a half-open rally behind.
        const viewer = { id: identity.userId, role: identity.role }
        const startWindow = await deps.createPlaybackWindow(
          captureSessionId,
          proposal.startUs,
          viewer,
        )
        const endWindow = await deps.createPlaybackWindow(captureSessionId, proposal.endUs, viewer)
        if (openRevision === null) {
          const started = await boundaryCommand(deps, {
            ...shared,
            kind: 'START_RALLY',
            window: startWindow,
            commandId: proposalUuid(proposal.id, 'start'),
            baseRevision: '0',
          })
          if (started.type !== 'command_ack') {
            reject(started.message ?? started.code)
            continue
          }
          openRevision = started.result_revision
        }
        const baseRevision = openRevision
        const ended = await persistently(() =>
          boundaryCommand(deps, {
            ...shared,
            kind: 'END_RALLY',
            window: endWindow,
            commandId: proposalUuid(proposal.id, 'end'),
            baseRevision,
          }),
        )
        if (ended.type !== 'command_ack') {
          await voidOpenRally(baseRevision)
          reject(ended.message ?? ended.code)
          continue
        }
      } catch (error) {
        if (openRevision !== null)
          await persistently(() => voidOpenRally(openRevision!)).catch(() => undefined)
        reject(error instanceof Error ? error.message : '無法建立回合草稿', openRevision === null)
        continue
      }
    await database.rallyProposal.update({
      where: { id: proposal.id },
      data: {
        status: RallyProposalStatus.ACCEPTED,
        acceptedRallyId: rallyId,
        decidedAt: new Date(),
      },
    })
    results.push({ proposal_id: proposal.id, rally_id: rallyId, accepted: true, message: null })
  }
  return results
}

export async function dismissRallyProposals(
  database: PrismaClient,
  identity: RallyScanIdentity,
  proposalIds: readonly string[],
) {
  const proposals = await database.rallyProposal.findMany({
    where: { id: { in: [...proposalIds] } },
    select: { scanRun: { select: { matchId: true } } },
  })
  for (const matchId of new Set(proposals.map(p => p.scanRun.matchId)))
    await requireEditableMatch(database, matchId, identity)
  const updated = await database.rallyProposal.updateMany({
    where: { id: { in: [...proposalIds] }, status: RallyProposalStatus.PENDING },
    data: { status: RallyProposalStatus.DISMISSED, decidedAt: new Date() },
  })
  return updated.count
}

/** Media is looked at again from this far before the first undecided moment. */
const FOLLOW_CONTEXT_US = 45_000_000n
/** A range may not grow beyond this, or an endless warm-up would be looked at forever. */
const FOLLOW_MAX_US = 300_000_000n
const HOLE_US = 500_000n
/** Uploads are stored in parallel; a missing piece gets this long to arrive. */
const HOLE_PATIENCE_MS = 120_000
const LAST_PIECE_MS = 180_000
/** With pieces known to be missing: the worker tries for six hours and then gives them up. */
const MISSING_PIECE_MS = 7 * 3_600_000

/**
 * The next range of a capture that is still arriving, or null while there is nothing new. Ranges
 * end where stored media ends, and wait for a piece that is still being stored.
 */
export function planFollow<T extends ScanSegment & { readyAt: Date | null }>(
  segments: readonly T[],
  state: { cursorUs: bigint; seenUs: bigint; ended: boolean },
  now = Date.now(),
): (ScanChunk<T> & { closed: boolean; final: boolean }) | null {
  let end: bigint | null = null
  let previous: T | null = null
  let more = false
  for (const segment of segments) {
    const hole = previous !== null && segment.captureStartUs - previous.captureEndUs > HOLE_US
    if (
      hole &&
      !state.ended &&
      segment.captureEndUs > state.seenUs &&
      now - (segment.readyAt?.getTime() ?? now) < HOLE_PATIENCE_MS
    )
      break
    if (
      end !== null &&
      segment.captureEndUs - state.cursorUs > FOLLOW_MAX_US &&
      end > state.seenUs
    ) {
      more = true
      break
    }
    end = segment.captureEndUs
    previous = segment
  }
  if (end === null) return null
  const final = state.ended && !more
  if (end <= state.seenUs && !final) return null
  const coreStartUs = state.cursorUs
  const coreEndUs = end > coreStartUs ? end : coreStartUs + 1n
  const covered = segments.filter(
    s => s.captureStartUs < coreEndUs && s.captureEndUs > coreStartUs - FOLLOW_CONTEXT_US,
  )
  if (covered.length === 0) return null
  return {
    coreStartUs,
    coreEndUs,
    segments: covered.slice(-MAX_SEGMENTS_PER_CHUNK),
    closed: final || coreEndUs - coreStartUs >= FOLLOW_MAX_US,
    final,
  }
}

/** Automatic marks are made in the name of the editor of the match who was here last. */
export async function automaticIdentity(database: PrismaClient, matchId: string) {
  const members = await database.matchMember.findMany({
    where: { matchId, role: { in: EDITOR_ROLES } },
    select: { userId: true, role: true },
  })
  const session = await database.deviceSession.findFirst({
    where: { userId: { in: members.map(member => member.userId) }, revokedAt: null },
    orderBy: { lastSeenAt: 'desc' },
    select: { id: true, userId: true },
  })
  return session
    ? {
        requestedByUserId: session.userId,
        automaticDeviceSessionId: session.id,
        automaticRole: members.find(member => member.userId === session.userId)!.role,
      }
    : null
}

/** Uploads, streams and web videos alike: looks at whatever arrived since the last call. */
export async function followCaptures(
  database: PrismaClient,
  onError: (error: unknown, matchId: string) => void,
): Promise<string[]> {
  const captures = await database.captureSession.findMany({
    where: {
      autoScan: true,
      match: { deletionRequestedAt: null },
      createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      programs: { some: { segments: { some: { readyAt: { not: null } } } } },
      NOT: {
        programs: {
          some: { rallyScanRuns: { some: { live: true, status: { notIn: ACTIVE } } } },
        },
      },
    },
    select: {
      id: true,
      matchId: true,
      status: true,
      completionExpectedSegments: true,
      programs: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { id: true } },
    },
  })
  const changed: string[] = []
  for (const capture of captures)
    try {
      if (await followCapture(database, capture)) changed.push(capture.matchId)
    } catch (error) {
      onError(error, capture.matchId)
    }
  return changed
}

async function followCapture(
  database: PrismaClient,
  capture: {
    id: string
    matchId: string
    status: CaptureStatus
    completionExpectedSegments: number | null
    programs: Array<{ id: string }>
  },
): Promise<boolean> {
  const dvrProgramId = capture.programs[0]!.id
  let run = await database.rallyScanRun.findFirst({ where: { dvrProgramId, live: true } })
  const session = run?.automaticDeviceSessionId
    ? await database.deviceSession.findFirst({
        where: { id: run.automaticDeviceSessionId, revokedAt: null },
        select: { id: true },
      })
    : null
  if (!session) {
    const identity = await automaticIdentity(database, capture.matchId)
    if (!identity) return false
    run = run
      ? await database.rallyScanRun.update({ where: { id: run.id }, data: identity })
      : await database.rallyScanRun.create({
          data: {
            matchId: capture.matchId,
            dvrProgramId,
            ...identity,
            live: true,
            status: JobStatus.RUNNING,
            recipeNamespace: RALLY_SCAN_RECIPE,
            startUs: 0n,
            endUs: 0n,
          },
        })
  }
  const { id: scanRunId } = run!
  const last = await database.rallyScanChunk.findFirst({
    where: { scanRunId },
    orderBy: { ordinal: 'desc' },
    select: {
      id: true,
      ordinal: true,
      coreEndUs: true,
      final: true,
      materializedAt: true,
      providerJob: { select: { status: true } },
    },
  })
  if (last && !last.materializedAt) {
    if (last.providerJob.status !== JobStatus.FAILED) return false
    // The job was tried several times already. Go on behind it instead of stopping for good.
    await database.$transaction([
      database.rallyScanChunk.update({
        where: { id: last.id },
        data: { materializedAt: new Date() },
      }),
      database.rallyScanRun.update({
        where: { id: scanRunId },
        data: {
          cursorUs: last.coreEndUs,
          endUs: last.coreEndUs,
          openStartUs: null,
          openServingSide: null,
          errorMessage: '有一段影片無法辨識，請人工補標',
          ...(last.final ? { status: JobStatus.COMPLETED, completedAt: new Date() } : {}),
        },
      }),
    ])
    return true
  }
  const current = await database.rallyScanRun.findUniqueOrThrow({ where: { id: scanRunId } })
  const segments = await database.dvrSegment.findMany({
    where: {
      ...readySegments(dvrProgramId),
      captureEndUs: { gt: current.cursorUs - FOLLOW_CONTEXT_US },
    },
    orderBy: { captureStartUs: 'asc' },
    take: MAX_SEGMENTS_PER_CHUNK,
    select: SEGMENT_SELECT,
  })
  const chunk = planFollow(segments, {
    cursorUs: current.cursorUs,
    seenUs: last ? current.endUs : -1n,
    ended:
      capture.status === CaptureStatus.FINISHED ||
      capture.status === CaptureStatus.FAILED ||
      // A piece that cannot be stored keeps the capture from finishing. Do not wait for it forever.
      (capture.status === CaptureStatus.STOPPING &&
        Date.now() - (segments.at(-1)?.readyAt?.getTime() ?? Date.now()) >
          (capture.completionExpectedSegments === null ? LAST_PIECE_MS : MISSING_PIECE_MS)),
  })
  if (!chunk) return false
  await database.$transaction(tx =>
    createScanChunk(tx, {
      scanRunId,
      matchId: capture.matchId,
      captureSessionId: capture.id,
      dvrProgramId,
      ordinal: (last?.ordinal ?? -1) + 1,
      chunk,
      closed: chunk.closed,
      final: chunk.final,
    }),
  )
  return true
}

/** A pause this short was a slip of the finger: nothing is left out for it. */
const PAUSE_SLIP_US = 20_000_000n

/**
 * Whether rallies are looked for by itself. What a stream showed during a pause was not meant to be
 * looked at, so it goes on from now; a film that is still arriving goes on where it stopped.
 */
export async function setAutoScan(
  database: PrismaClient,
  identity: RallyScanIdentity,
  input: { matchId: string; captureSessionId: string; enabled: boolean },
) {
  await requireEditableMatch(database, input.matchId, identity)
  const capture = await database.captureSession.findFirst({
    where: { id: input.captureSessionId, matchId: input.matchId },
    select: { autoScan: true, status: true, sourceKind: true },
  })
  if (!capture) fail('找不到影片來源', 'NOT_FOUND')
  await database.$transaction(async tx => {
    if (
      input.enabled &&
      !capture.autoScan &&
      capture.status === CaptureStatus.LIVE &&
      LIVE_SOURCES.includes(capture.sourceKind)
    )
      await skipPause(tx, input.captureSessionId)
    await tx.captureSession.update({
      where: { id: input.captureSessionId },
      data: { autoScan: input.enabled },
    })
  })
  return input.enabled
}

async function skipPause(tx: Prisma.TransactionClient, captureSessionId: string) {
  const run = await tx.rallyScanRun.findFirst({
    where: { live: true, status: { in: ACTIVE }, dvrProgram: { captureSessionId } },
    select: { id: true, dvrProgramId: true, endUs: true },
  })
  if (!run) return
  const newest = await tx.dvrSegment.findFirst({
    where: readySegments(run.dvrProgramId),
    orderBy: { captureEndUs: 'desc' },
    select: { captureEndUs: true },
  })
  if (!newest || newest.captureEndUs - run.endUs < PAUSE_SLIP_US) return
  await tx.rallyScanRun.update({
    where: { id: run.id },
    data: {
      cursorUs: newest.captureEndUs,
      endUs: newest.captureEndUs,
      openStartUs: null,
      openServingSide: null,
    },
  })
}
