import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PrismaClient } from '@volleyball-monitoring/db'
import type { JobWithMetadata, PgBoss } from 'pg-boss'
import {
  MEDIA_INGEST_QUEUE,
  scanActiveCaptureDirectory,
  type ActiveCaptureDirectory,
  type MediaIngestEnvelope,
} from './indexer-runtime.js'
import type { PrismaIngestRepository } from './prisma-ingest-repository.js'
import { recordPermanentMediaIngestFailure } from './source-work.js'

/** The scanner takes in fresh files within a second; only what it missed is looked after here. */
const SCANNER_HEAD_START_MS = 60_000
/** A piece that took the worker down this often is not tried again. */
const MAX_LOST_WORKERS = 10
/** One try a minute for six hours: longer than an outage of the storage or the database. */
const MAX_OTHER_ATTEMPTS = 360
/** Written by the worker's own cutter; only these names tell the place of a piece in the film. */
const FILM_TIME_NAME = /\/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{6}\.[^./]+$/

export const WORKER_LOST = 'WORKER_LOST'
export const PIECE_OUT_OF_ORDER = 'PIECE_OUT_OF_ORDER'

export type GivenUpPiece = { sourceJobId: string; captureSessionId: string; code: string }

/** What the database knows about the pieces of the unfinished films. */
export type PieceLedger = {
  unfinishedCaptures(): Promise<ActiveCaptureDirectory[]>
  /** Pieces that are ready, and the one that is being written. */
  takenIn(captureSessionId: string): Promise<{ ready: Set<string>; reserved: Set<string> }>
  /** Pieces that failed for good, with the reason. */
  givenUp(captureSessionId: string): Promise<Map<string, string>>
  giveUp(piece: GivenUpPiece): Promise<void>
  /** Give pieces that failed one more chance. */
  forgetFailures(sourceJobIds: string[]): Promise<void>
}

export function createPieceLedger(
  database: PrismaClient,
  repository: Pick<PrismaIngestRepository, 'abandonReservation'>,
): PieceLedger {
  return {
    async unfinishedCaptures() {
      const captures = await database.captureSession.findMany({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, ingestPath: true },
        where: { status: { in: ['STARTING', 'LIVE', 'STOPPING'] } },
      })
      return captures.map(capture => ({
        captureSessionId: capture.id,
        ingestPath: capture.ingestPath,
      }))
    },
    async takenIn(captureSessionId) {
      const [ready, reserved] = await Promise.all([
        database.mediaExtent.findMany({
          select: { sourceJobId: true },
          where: { captureSessionId, sourceJobId: { not: null }, status: 'ARCHIVE_VERIFIED' },
        }),
        // A piece that opens an epoch gives it its own id.
        database.dvrSegment.findMany({
          select: { captureEpochId: true },
          where: { program: { captureSessionId }, readyAt: null, isGap: false },
        }),
      ])
      return {
        ready: new Set(ready.map(extent => extent.sourceJobId!)),
        reserved: new Set(reserved.map(segment => segment.captureEpochId)),
      }
    },
    async givenUp(captureSessionId) {
      const failures = await database.mediaIngestFailure.findMany({
        select: { sourceJobId: true, code: true },
        where: { captureSessionId },
      })
      return new Map(failures.map(failure => [failure.sourceJobId, failure.code]))
    },
    async giveUp(piece) {
      await repository.abandonReservation(piece.captureSessionId, piece.sourceJobId)
      await recordPermanentMediaIngestFailure(database, piece)
    },
    async forgetFailures(sourceJobIds) {
      await database.mediaIngestFailure.deleteMany({ where: { sourceJobId: { in: sourceJobIds } } })
    },
  }
}

/** Length of the film that is missing right before this piece, or null when nothing is. */
export async function lostFilmBeforeUs(
  spoolRoot: string,
  envelope: MediaIngestEnvelope,
  givenUp: ReadonlyMap<string, string>,
): Promise<string | null> {
  if (givenUp.size === 0 || !FILM_TIME_NAME.test(envelope.candidate)) return null
  const pieces = await scanActiveCaptureDirectory(spoolRoot, {
    captureSessionId: envelope.captureSessionId,
    ingestPath: dirname(envelope.candidate),
  })
  const index = pieces.findIndex(piece => piece.epochCandidateId === envelope.epochCandidateId)
  let firstLost = index
  while (firstLost > 0 && givenUp.has(pieces[firstLost - 1]!.epochCandidateId)) firstLost -= 1
  // Without a readable piece in front the film simply starts here.
  if (firstLost <= 0 || firstLost === index) return null
  const lostUs = BigInt(envelope.sourceOrder) - BigInt(pieces[firstLost]!.sourceOrder)
  return lostUs > 0n ? lostUs.toString() : null
}

/** One job of the queue: skip what is given up, and leave a gap where pieces were lost. */
export async function takeInPiece(
  envelope: MediaIngestEnvelope,
  deps: {
    spoolRoot: string
    ledger: Pick<PieceLedger, 'givenUp'>
    ingest: (envelope: MediaIngestEnvelope) => Promise<void>
  },
): Promise<void> {
  const givenUp = await deps.ledger.givenUp(envelope.captureSessionId)
  // Later pieces may already count on this one being gone.
  if (givenUp.has(envelope.epochCandidateId)) return
  const explicitGapBeforeUs =
    envelope.explicitGapBeforeUs ?? (await lostFilmBeforeUs(deps.spoolRoot, envelope, givenUp))
  await deps.ingest({ ...envelope, explicitGapBeforeUs })
}

type RecoveryBoss = Pick<PgBoss, 'deleteJob' | 'findJobs' | 'resume' | 'retry'>
type IngestJob = JobWithMetadata<MediaIngestEnvelope>

/** The process that worked on the job went away, or hung until its time was up. */
function lostItsWorker(job: IngestJob): boolean {
  const value = (job.output as { value?: { message?: unknown } } | null)?.value
  return value?.message === 'job heartbeat timeout' || value?.message === 'job timed out'
}

function failureCode(job: IngestJob): string {
  if (lostItsWorker(job)) return WORKER_LOST
  const code = (job.output as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{1,120}$/.test(code) ? code : 'ATTEMPTS_EXHAUSTED'
}

/**
 * Bring every piece of one unfinished film back on its way: ready, given up, or waiting in the
 * queue in film order. Jobs that failed, were cancelled or never came into being are started
 * again from the spool.
 */
export async function recoverCapturePieces(
  boss: RecoveryBoss,
  send: (envelope: MediaIngestEnvelope) => Promise<unknown>,
  ledger: PieceLedger,
  spoolRoot: string,
  capture: ActiveCaptureDirectory,
  options: { workerStarting: boolean },
): Promise<number> {
  const { captureSessionId } = capture
  const now = Date.now()
  const pieces = await scanActiveCaptureDirectory(spoolRoot, capture)
  if (pieces.length === 0) return 0
  // The jobs first: one that completes in between is then already in the ledger.
  const jobs = new Map(
    (await boss.findJobs<MediaIngestEnvelope>(MEDIA_INGEST_QUEUE, { key: captureSessionId })).map(
      job => [job.id, job],
    ),
  )
  const { ready, reserved } = await ledger.takenIn(captureSessionId)
  const givenUp = await ledger.givenUp(captureSessionId)
  const lastTakenIn = pieces.findLastIndex(
    piece => ready.has(piece.epochCandidateId) || reserved.has(piece.epochCandidateId),
  )

  const giveUp = async (sourceJobId: string, code: string) => {
    await ledger.giveUp({ sourceJobId, captureSessionId, code })
    givenUp.set(sourceJobId, code)
  }

  const startedOver = new Set<string>()
  if (options.workerStarting) {
    // A new worker may read what the last one could not, as long as no later piece has taken
    // its place in the film.
    const again = pieces
      .slice(lastTakenIn + 1)
      .map(piece => piece.epochCandidateId)
      .filter(id => givenUp.has(id) && givenUp.get(id) !== WORKER_LOST)
    if (again.length > 0) await ledger.forgetFailures(again)
    for (const id of again) {
      givenUp.delete(id)
      startedOver.add(id)
    }
    for (const [id, job] of jobs) {
      if (startedOver.has(id) || (job.state === 'failed' && !lostItsWorker(job))) {
        await boss.deleteJob(MEDIA_INGEST_QUEUE, id)
        jobs.delete(id)
        startedOver.add(id)
      }
    }
  }

  // Ready or given up: a failed job left behind would hold up all later pieces.
  const isSettled = (id: string) => ready.has(id) || givenUp.has(id)
  for (const [id, job] of jobs) {
    if (isSettled(id) && job.state === 'failed') await boss.deleteJob(MEDIA_INGEST_QUEUE, id)
  }

  // A live recording may still be growing. Files that were queued before are complete.
  const isComplete = async (piece: MediaIngestEnvelope) => {
    if (jobs.has(piece.epochCandidateId) || startedOver.has(piece.epochCandidateId)) return true
    const { mtimeMs } = await stat(join(spoolRoot, piece.candidate))
    return now - mtimeMs >= SCANNER_HEAD_START_MS
  }

  let recovered = 0
  // The queue goes by age: behind a piece that was lost, all later ones have to be queued anew.
  let queueAnew = false
  // Behind a piece that waits for its next try the later ones stay cancelled on purpose.
  let nextTryAhead = false
  for (const [index, piece] of pieces.entries()) {
    const id = piece.epochCandidateId
    const job = jobs.get(id)
    if (isSettled(id) || job?.state === 'active') continue
    if (index < lastTakenIn) {
      await giveUp(id, PIECE_OUT_OF_ORDER)
      if (job) await boss.deleteJob(MEDIA_INGEST_QUEUE, id)
    } else if (queueAnew || !job || job.state === 'completed') {
      // Everything behind a file that is not complete yet is younger still.
      if (!(await isComplete(piece))) break
      if (job) await boss.deleteJob(MEDIA_INGEST_QUEUE, id)
      await send(piece)
      queueAnew = true
    } else if (job.state === 'cancelled') {
      if (nextTryAhead) continue
      await boss.resume(MEDIA_INGEST_QUEUE, id)
    } else if (job.state === 'failed') {
      if (job.retryCount >= (lostItsWorker(job) ? MAX_LOST_WORKERS : MAX_OTHER_ATTEMPTS)) {
        await giveUp(id, failureCode(job))
        await boss.deleteJob(MEDIA_INGEST_QUEUE, id)
      } else await boss.retry(MEDIA_INGEST_QUEUE, id)
    } else {
      if (job.state === 'retry' && job.startAfter.getTime() > now) nextTryAhead = true
      continue
    }
    recovered += 1
  }
  return recovered
}
