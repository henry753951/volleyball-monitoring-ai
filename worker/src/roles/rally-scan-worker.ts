import { readFile } from 'node:fs/promises'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  CourtSide,
  JobStatus,
  Prisma,
  ProviderArtifactDirection,
  ProviderWorkKind,
} from '@volleyball-monitoring/db/client'
import Ajv2020 from 'ajv/dist/2020.js'
import { isRecord, verifiedSemanticContentSha } from '../services/reid-artifacts.js'
import {
  createWorkflowMinio,
  readVerifiedObject,
  UnreadableObjectError,
  type WorkflowMinio,
} from '../workflow/minio.js'
import { createPollingLifecycle } from '../workflow/poller.js'

const JSON_MAX_BYTES = 4n * 1024n * 1024n
const LEASE_MS = 60_000
/** The next piece of a live match waits for this result, so it is not tried for ever. */
const PATIENCE_MS = 5 * 60_000
const contractsRoot = new URL('../../../packages/contracts/ai/', import.meta.url)
const validateResult = new Ajv2020({ allErrors: true, strict: false }).compile(
  JSON.parse(await readFile(new URL('rally-scan-result.schema.json', contractsRoot), 'utf8')),
)

export interface ScanProposal {
  startUs: bigint
  endUs: bigint
  confidencePermille: number
  servingSide: CourtSide | null
}

const SIDES: Record<string, CourtSide> = { left: CourtSide.LEFT, right: CourtSide.RIGHT }

export class RallyScanMaterializationError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message)
    this.name = 'RallyScanMaterializationError'
  }
}

/** The provider result must echo its immutable request and stay inside its own core range. */
export function parseRallyScanResult(
  value: unknown,
  request: Record<string, unknown>,
): ScanProposal[] {
  const invalid = (message: string) => new RallyScanMaterializationError(message, false)
  if (!isRecord(value) || !validateResult(value))
    throw invalid('rally scan result failed schema validation')
  try {
    verifiedSemanticContentSha(value, 'rally scan result')
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : 'rally scan content hash is invalid')
  }
  for (const key of [
    'provider_job_id',
    'scan_run_id',
    'recipe_namespace',
    'core_start_us',
    'core_end_us',
  ])
    if (value[key] !== request[key]) throw invalid(`rally scan ${key} passthrough mismatch`)
  const coreStartUs = BigInt(String(request.core_start_us))
  const coreEndUs = BigInt(String(request.core_end_us))
  let previousEnd = -1n
  return (value.proposals as Array<Record<string, unknown>>).map(row => {
    const startUs = BigInt(String(row.start_capture_time_us))
    const endUs = BigInt(String(row.end_capture_time_us))
    const middle = (startUs + endUs) / 2n
    if (endUs <= startUs || startUs < previousEnd)
      throw invalid('rally scan proposals must be positive, ordered and disjoint')
    if (middle < coreStartUs || middle >= coreEndUs)
      throw invalid('rally scan proposal is outside its core range')
    previousEnd = endUs
    return {
      startUs,
      endUs,
      confidencePermille: Number(row.confidence_permille),
      servingSide: SIDES[String(row.serving_side)] ?? null,
    }
  })
}

/** Neighbouring chunks may place the same boundary differently; the earlier proposal wins. */
export function withoutOverlap(
  proposals: readonly ScanProposal[],
  existing: readonly { startUs: bigint; endUs: bigint }[],
): ScanProposal[] {
  return proposals.filter(
    item => !existing.some(other => item.startUs < other.endUs && item.endUs > other.startUs),
  )
}

/** A rally must be over for this long before its end is believed while media still arrives. */
const SETTLE_US = 4_000_000n

/**
 * Splits what one look at arriving media found into finished rallies and the one still being
 * played. The next look starts at `cursorUs`.
 */
export function settleFollow(
  proposals: readonly ScanProposal[],
  range: { startUs: bigint; endUs: bigint; closed: boolean; decidedUs: bigint },
) {
  const believedUs = range.closed ? range.endUs : range.endUs - SETTLE_US
  const finished: ScanProposal[] = []
  let open: ScanProposal | null = null
  let decidedUs = range.decidedUs
  for (const item of proposals) {
    if (item.endUs > believedUs) {
      open ??= item
      continue
    }
    const startUs = item.startUs > decidedUs ? item.startUs : decidedUs
    if (item.endUs <= startUs) continue
    finished.push({ ...item, startUs })
    decidedUs = item.endUs
  }
  let cursorUs = open !== null && open.startUs < believedUs ? open.startUs : believedUs
  for (const minimum of [range.startUs, finished.at(-1)?.endUs ?? 0n])
    if (cursorUs < minimum) cursorUs = minimum
  return {
    finished,
    openStartUs: open?.startUs ?? null,
    openServingSide: open?.servingSide ?? null,
    cursorUs,
  }
}

async function settleRun(tx: Prisma.TransactionClient, scanRunId: string) {
  const open = await tx.rallyScanChunk.count({
    where: { scanRunId, materializedAt: null },
  })
  if (open === 0)
    await tx.rallyScanRun.updateMany({
      where: { id: scanRunId, status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] } },
      data: { status: JobStatus.COMPLETED, completedAt: new Date() },
    })
}

export async function materializeRallyScan(
  database: PrismaClient,
  storage: WorkflowMinio,
  providerJob: Prisma.ProviderJobGetPayload<{
    include: { artifacts: { include: { mediaAsset: true } }; rallyScanChunk: true }
  }>,
) {
  const chunk = providerJob.rallyScanChunk
  if (!chunk || !isRecord(providerJob.requestPayload))
    throw new RallyScanMaterializationError('rally scan job has no chunk or request', false)
  const outputs = providerJob.artifacts.filter(item => item.artifactKind === 'RALLY_SCAN_RESULT')
  if (outputs.length !== 1)
    throw new RallyScanMaterializationError('rally scan requires exactly one result', false)
  const bytes = await readVerifiedObject(storage.client, outputs[0]!.mediaAsset, JSON_MAX_BYTES)
  let payload: unknown
  try {
    payload = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new RallyScanMaterializationError('rally scan result is not JSON', false)
  }
  const proposals = parseRallyScanResult(payload, providerJob.requestPayload)
  await database.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "RallyScanRun" WHERE "id" = ${chunk.scanRunId}::uuid FOR UPDATE`
    const current = await tx.rallyScanChunk.findUniqueOrThrow({ where: { id: chunk.id } })
    if (!current.materializedAt) {
      const existing = await tx.rallyProposal.findMany({
        where: { scanRunId: chunk.scanRunId },
        select: { startUs: true, endUs: true },
      })
      const run = await tx.rallyScanRun.findUniqueOrThrow({
        where: { id: chunk.scanRunId },
        select: { live: true },
      })
      const follow = run.live
        ? settleFollow(proposals, {
            startUs: current.coreStartUs,
            endUs: current.coreEndUs,
            closed: current.closed,
            decidedUs: existing.reduce((end, item) => (item.endUs > end ? item.endUs : end), 0n),
          })
        : null
      await tx.rallyProposal.createMany({
        data: withoutOverlap(follow?.finished ?? proposals, existing).map(item => ({
          scanRunId: chunk.scanRunId,
          ...item,
        })),
      })
      await tx.rallyScanChunk.update({
        where: { id: chunk.id },
        data: { materializedAt: new Date() },
      })
      if (follow)
        await tx.rallyScanRun.update({
          where: { id: chunk.scanRunId },
          data: {
            cursorUs: follow.cursorUs,
            openStartUs: follow.openStartUs,
            openServingSide: follow.openServingSide,
            endUs: current.coreEndUs,
            ...(current.final ? { status: JobStatus.COMPLETED, completedAt: new Date() } : {}),
          },
        })
      else {
        await tx.rallyScanRun.updateMany({
          where: { id: chunk.scanRunId, status: JobStatus.QUEUED },
          data: { status: JobStatus.RUNNING },
        })
        await settleRun(tx, chunk.scanRunId)
      }
    }
    await tx.providerJob.update({
      where: { id: providerJob.id },
      data: { stage: 'materialized', leasedUntil: null, errorCode: null, errorMessage: null },
    })
  })
}

export function createRallyScanWorker(
  database: PrismaClient,
  options: {
    idleMs?: number
    disconnectOnStop?: boolean
    onError?: (error: unknown) => void
    storage?: WorkflowMinio
  } = {},
) {
  const storage = options.storage ?? createWorkflowMinio()

  /** One failed chunk fails the run visibly; proposals already found stay usable. */
  async function failBrokenRun(): Promise<boolean> {
    const broken = await database.rallyScanRun.findFirst({
      where: {
        live: false,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        chunks: { some: { materializedAt: null, providerJob: { status: JobStatus.FAILED } } },
        NOT: {
          chunks: {
            some: {
              materializedAt: null,
              providerJob: {
                status: { in: [JobStatus.QUEUED, JobStatus.RUNNING, JobStatus.COMPLETED] },
              },
            },
          },
        },
      },
      select: {
        id: true,
        chunks: {
          where: { materializedAt: null },
          select: { providerJob: { select: { errorMessage: true } } },
          take: 1,
        },
      },
    })
    if (!broken) return false
    await database.rallyScanRun.updateMany({
      where: { id: broken.id, status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] } },
      data: {
        status: JobStatus.FAILED,
        completedAt: new Date(),
        errorMessage: (broken.chunks[0]?.providerJob.errorMessage ?? '部分片段掃描失敗').slice(
          0,
          1_000,
        ),
      },
    })
    return true
  }

  async function processNext(): Promise<boolean> {
    const now = new Date()
    const claimable: Prisma.ProviderJobWhereInput = {
      workKind: ProviderWorkKind.RALLY_SCAN,
      // A look for the court belongs to nobody here; the server reads its answer.
      rallyScanChunk: { isNot: null },
      status: JobStatus.COMPLETED,
      availableAt: { lte: now },
      OR: [{ stage: 'completed' }, { stage: 'rally_scan_materializing', leasedUntil: { lt: now } }],
    }
    const candidate = await database.providerJob.findFirst({
      where: claimable,
      orderBy: { createdAt: 'asc' },
      include: {
        rallyScanChunk: true,
        artifacts: {
          where: { direction: ProviderArtifactDirection.OUTPUT },
          include: { mediaAsset: true },
        },
      },
    })
    if (!candidate) return failBrokenRun()
    const claimed = await database.providerJob.updateMany({
      where: { ...claimable, id: candidate.id },
      data: {
        stage: 'rally_scan_materializing',
        leasedUntil: new Date(now.getTime() + LEASE_MS),
      },
    })
    if (claimed.count !== 1) return false
    try {
      await materializeRallyScan(database, storage, candidate)
    } catch (error) {
      const terminal =
        error instanceof UnreadableObjectError ||
        (error instanceof RallyScanMaterializationError && !error.retryable) ||
        now.getTime() - (candidate.completedAt ?? candidate.createdAt).getTime() > PATIENCE_MS
      const message = (
        error instanceof Error ? error.message : 'unknown rally scan materialization failure'
      ).slice(0, 1_000)
      await database.providerJob.update({
        where: { id: candidate.id },
        data: terminal
          ? {
              status: JobStatus.FAILED,
              stage: 'rally_scan_materialization_failed',
              leasedUntil: null,
              errorCode: 'INVALID_RALLY_SCAN_ARTIFACT',
              errorMessage: message,
            }
          : {
              stage: 'completed',
              leasedUntil: null,
              availableAt: new Date(Date.now() + 30_000),
              errorCode: 'RALLY_SCAN_MATERIALIZATION_RETRY',
              errorMessage: message,
            },
      })
    }
    return true
  }

  return createPollingLifecycle(processNext, {
    ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    onError: error => {
      console.error(
        'rally-scan-worker loop error',
        error instanceof Error ? error.name : 'UnknownError',
      )
      options.onError?.(error)
    },
    ...(options.disconnectOnStop === false ? {} : { disconnect: () => database.$disconnect() }),
  })
}
