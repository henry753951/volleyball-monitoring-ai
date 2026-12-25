import { createHash, randomUUID } from 'node:crypto'
import type { AnnotationCommand, PlaybackWindowDescriptor } from '@volleyball-monitoring/contracts'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  ArtifactState,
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
import { newProviderCallbackCredential, providerRequestSha256 } from './provider-jobs.js'

export const RALLY_SCAN_RECIPE = 'rally-scan/player-ball-temporal-v1'
/** A core range is reported once; the overlap only supplies temporal context to the model. */
const CORE_US = 300_000_000n
const CONTEXT_US = 45_000_000n
const MAX_SEGMENTS_PER_CHUNK = 512
const ACTIVE = [JobStatus.QUEUED, JobStatus.RUNNING]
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
    where: {
      dvrProgramId: program.id,
      isGap: false,
      readyAt: { not: null },
      mediaAsset: {
        is: {
          state: ArtifactState.READY,
          deletedAt: null,
          sha256: { not: null },
          byteLength: { not: null },
        },
      },
    },
    orderBy: { captureStartUs: 'asc' },
    select: {
      id: true,
      captureStartUs: true,
      captureEndUs: true,
      mediaAsset: true,
      initAsset: true,
    },
  })
  const chunks = planRallyScanChunks(segments)
  if (chunks.length === 0) fail('影片尚未準備好，無法掃描', 'BAD_USER_INPUT')

  return database.$transaction(
    async tx => {
      // Serialize concurrent clicks so one program never has two active scans.
      await tx.$queryRaw`SELECT "id" FROM "DvrProgram" WHERE "id" = ${program.id}::uuid FOR UPDATE`
      const active = await tx.rallyScanRun.findFirst({
        where: { dvrProgramId: program.id, status: { in: ACTIVE } },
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
      for (const [ordinal, chunk] of chunks.entries()) {
        const providerJobId = randomUUID()
        const artifacts: Prisma.ProviderJobArtifactCreateManyInput[] = []
        const artifactIds = new Map<string, string>()
        const attach = (
          asset: NonNullable<(typeof segments)[number]['mediaAsset']>,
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
        const request = {
          schema_version: '1.0.0',
          provider_job_id: providerJobId,
          scan_run_id: run.id,
          match_id: input.matchId,
          capture_session_id: program.captureSessionId,
          dvr_program_id: program.id,
          recipe_namespace: RALLY_SCAN_RECIPE,
          core_start_us: chunk.coreStartUs.toString(),
          core_end_us: chunk.coreEndUs.toString(),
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
            idempotencyKey: `rally-scan:${run.id}:${ordinal}`,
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
            scanRunId: run.id,
            ordinal,
            coreStartUs: chunk.coreStartUs,
            coreEndUs: chunk.coreEndUs,
            providerJobId,
          },
        })
      }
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
    let openRevision: string | null = null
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
    try {
      // Resolve both ends first so missing media cannot leave a half-open rally behind.
      const viewer = { id: identity.userId, role: identity.role }
      const startWindow = await deps.createPlaybackWindow(
        captureSessionId,
        proposal.startUs,
        viewer,
      )
      const endWindow = await deps.createPlaybackWindow(captureSessionId, proposal.endUs, viewer)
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
      const ended = await persistently(() =>
        boundaryCommand(deps, {
          ...shared,
          kind: 'END_RALLY',
          window: endWindow,
          commandId: proposalUuid(proposal.id, 'end'),
          baseRevision: started.result_revision,
        }),
      )
      if (ended.type !== 'command_ack') {
        await voidOpenRally(started.result_revision)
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
