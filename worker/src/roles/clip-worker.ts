import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  JobStatus,
  MediaAssetKind,
  type Prisma,
  ProcessingStatus,
  ProviderArtifactDirection,
  ProviderWorkKind,
} from '@volleyball-monitoring/db/client'
import { parseSampleIndexDocument } from '@volleyball-monitoring/media/sample-index'
import {
  buildCanonicalClipFfmpegArgs,
  buildSmallClipFfmpegArgs,
  mapClipKeyPoint,
  parseCanonicalClipProbe,
  selectCanonicalClipRange,
  smallClipKey,
  type OutputProbePayload,
} from '../media/clip-timing.js'
import { resolveClipSources } from '../media/clip-source.js'
import { createNodeProbeRunner } from '../media/ffprobe.js'
import { callbackToken, sha256Hex, stableJson } from '../workflow/crypto.js'
import {
  appendVerifiedObject,
  createWorkflowMinio,
  readVerifiedObject,
  uploadFile,
} from '../workflow/minio.js'
import { createPollingLifecycle } from '../workflow/poller.js'
import { lockedCourt } from '../services/court-lines.js'

const runner = createNodeProbeRunner()
/** Renewed while the work goes on, so a clip whose worker ended is soon taken up again. */
const leaseMs = 2 * 60_000
const AI_JOB_SCHEMA_VERSION = '3.0.0'

async function runCommand(executable: string, args: string[], signal: AbortSignal) {
  const result = await runner(executable, args, {
    shell: false,
    timeoutMs: 10 * 60_000,
    maxOutputBytes: 4_000_000,
    signal,
  })
  if (result.code !== 0) throw new Error(`${executable} failed: ${result.stderr.slice(-1_000)}`)
  return result.stdout
}

async function probeCanonicalClip(
  filePath: string,
  fallback: { fpsNum: number; fpsDen: number },
  signal: AbortSignal,
) {
  const output = await runCommand(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,width,height,avg_frame_rate,time_base,start_pts,duration_ts:frame=media_type,pts,pkt_duration,key_frame',
      '-of',
      'json',
      filePath,
    ],
    signal,
  )
  return { payload: JSON.parse(output) as OutputProbePayload, fallback }
}

async function sourceTransfer(filePath: string, signal: AbortSignal) {
  const output = await runCommand(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=color_transfer',
      '-of',
      'default=nk=1:nw=1',
      filePath,
    ],
    signal,
  )
  return output.trim().split('\n')[0] ?? null
}

export async function claimClipJob(database: PrismaClient) {
  return database.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; exhausted: boolean }>>`
      SELECT id, "attemptCount" >= "maxAttempts" AS exhausted FROM "ClipJob"
      WHERE (status = 'QUEUED' AND "availableAt" <= NOW() AND "attemptCount" < "maxAttempts")
        OR (status = 'RUNNING' AND "leasedUntil" < NOW())
      ORDER BY "availableAt", "createdAt", id
      FOR UPDATE SKIP LOCKED LIMIT 1
    `
    const { id, exhausted } = rows[0] ?? {}
    if (!id) return null
    // The program ended during the last try. The rally says so, and a person can ask again.
    if (exhausted) {
      await failClipJob(tx, id, new Error('clip generation was interrupted on its last try'))
      return null
    }
    return tx.clipJob.update({
      where: { id },
      data: {
        status: JobStatus.RUNNING,
        attemptCount: { increment: 1 },
        leasedUntil: new Date(Date.now() + leaseMs),
        startedAt: new Date(),
        errorCode: null,
        errorMessage: null,
      },
    })
  })
}

async function failClipJob(
  database: PrismaClient | Prisma.TransactionClient,
  jobId: string,
  error: unknown,
) {
  const current = await database.clipJob.findUnique({
    where: { id: jobId },
    select: { attemptCount: true, maxAttempts: true, submissionId: true },
  })
  if (!current) return
  const terminal = current.attemptCount >= current.maxAttempts
  await Promise.all([
    database.clipJob.update({
      where: { id: jobId },
      data: {
        status: terminal ? JobStatus.FAILED : JobStatus.QUEUED,
        leasedUntil: null,
        availableAt: new Date(Date.now() + Math.min(5_000, 1_000 * 2 ** current.attemptCount)),
        errorCode: 'CLIP_GENERATION_FAILED',
        errorMessage:
          error instanceof Error ? error.message.slice(0, 500) : 'clip generation failed',
      },
    }),
    database.rally.updateMany({
      where: { activeSubmissionId: current.submissionId, voidedAt: null },
      data: { processingStatus: terminal ? ProcessingStatus.FAILED : ProcessingStatus.CLIP_QUEUED },
    }),
  ])
}

export function createClipWorker(
  database: PrismaClient,
  options: {
    idleMs?: number
    disconnectOnStop?: boolean
    onError?: (error: unknown) => void
  } = {},
) {
  const storage = createWorkflowMinio()
  const callbackSecret = process.env.AI_CALLBACK_TOKEN_SECRET ?? ''

  async function processNext(signal: AbortSignal): Promise<boolean> {
    const claimed = await claimClipJob(database)
    if (!claimed) return false
    const directory = await mkdtemp(join(tmpdir(), 'volleyball-clip-'))
    const cancellation = new AbortController()
    let checkingCancellation = false
    const cancellationMonitor = setInterval(() => {
      if (checkingCancellation || cancellation.signal.aborted) return
      checkingCancellation = true
      void database.clipJob
        .findUnique({ where: { id: claimed.id }, select: { status: true } })
        .then(current => {
          if (
            !current ||
            current.status === JobStatus.CANCELLED ||
            current.status === JobStatus.SUPERSEDED
          )
            cancellation.abort('processing clip cancelled')
        })
        .finally(() => {
          checkingCancellation = false
        })
    }, 500)
    const leaseRenewal = setInterval(() => {
      void database.clipJob
        .updateMany({
          where: { id: claimed.id, status: JobStatus.RUNNING },
          data: { leasedUntil: new Date(Date.now() + leaseMs) },
        })
        .catch(() => undefined)
    }, leaseMs / 4)
    const jobSignal = AbortSignal.any([signal, cancellation.signal])
    const ensureActive = async () => {
      const current = await database.clipJob.findUnique({
        where: { id: claimed.id },
        select: { status: true },
      })
      if (!current || current.status !== JobStatus.RUNNING) {
        cancellation.abort('processing clip cancelled')
        throw new Error('PROCESSING_CANCELLED')
      }
    }
    try {
      const job = await database.clipJob.findUniqueOrThrow({
        where: { id: claimed.id },
        include: {
          submission: {
            include: {
              boundaries: { orderBy: { kind: 'asc' } },
              rally: { include: { program: true } },
              keyPoints: { orderBy: { sequenceIndex: 'asc' } },
            },
          },
        },
      })
      const program = job.submission.rally.program
      const firstPoint =
        job.submission.boundaries.find(boundary => boundary.kind === 'START') ??
        job.submission.keyPoints[0]
      const segments = await resolveClipSources(database, {
        dvrProgramId: program.id,
        captureSessionId: program.captureSessionId,
        requestedStartCaptureUs: job.requestedStartCaptureUs,
        requestedEndCaptureUs: job.requestedEndCaptureUs,
        anchorCaptureTimeUs: firstPoint?.captureTimeUs ?? null,
      })
      const indexedSegments = await Promise.all(
        segments.map(async segment => {
          const document = JSON.parse(
            (await readVerifiedObject(storage.client, segment.sampleIndexAsset!)).toString('utf8'),
          )
          const index = parseSampleIndexDocument(document, {
            epochId: segment.captureEpoch.id,
            sourcePtsOrigin: segment.captureEpoch.sourcePtsOrigin,
            captureTimeOriginUs: segment.captureEpoch.captureTimeOriginUs,
            captureFrameOrigin: segment.captureEpoch.captureFrameOrigin,
            timeBase: {
              num: BigInt(segment.captureEpoch.sourceTimeBaseNum),
              den: BigInt(segment.captureEpoch.sourceTimeBaseDen),
            },
          })
          return {
            id: segment.id,
            captureEpochId: segment.captureEpochId,
            captureStartUs: segment.captureStartUs,
            captureEndUs: segment.captureEndUs,
            sourcePtsStart: segment.sourcePtsStart,
            sourcePtsEnd: segment.sourcePtsEnd,
            firstFrameIndex: segment.firstFrameIndex,
            frameCount: segment.frameCount,
            index,
          }
        }),
      )
      const selection = selectCanonicalClipRange(
        indexedSegments,
        job.requestedStartCaptureUs,
        job.requestedEndCaptureUs,
        [...job.submission.boundaries, ...job.submission.keyPoints],
      )
      const actualStart = selection.actualStartCaptureUs
      const actualEnd = selection.actualEndCaptureUs

      const sourceListPath = join(directory, 'source.concat.txt')
      const sourceSegmentPaths: string[] = []
      for (const [index, segment] of segments.entries()) {
        const sourceSegmentPath = join(directory, `source-${index.toString().padStart(4, '0')}.mp4`)
        await appendVerifiedObject(storage.client, segment.initAsset!, sourceSegmentPath)
        await appendVerifiedObject(storage.client, segment.mediaAsset!, sourceSegmentPath)
        sourceSegmentPaths.push(sourceSegmentPath)
      }
      await writeFile(
        sourceListPath,
        // The container's own duration can miss the last frame, which would put two frames on the
        // same moment at every join.
        `${sourceSegmentPaths
          .map((filePath, index) => {
            const { captureStartUs, captureEndUs } = segments[index]!
            return `file '${filePath}'\nduration ${Number(captureEndUs - captureStartUs)}us`
          })
          .join('\n')}\n`,
        'utf8',
      )
      await ensureActive()
      const outputPath = join(directory, 'canonical.mp4')
      await runCommand(
        'ffmpeg',
        buildCanonicalClipFfmpegArgs(
          sourceListPath,
          outputPath,
          selection,
          'concat',
          await sourceTransfer(sourceSegmentPaths[0]!, jobSignal),
        ),
        jobSignal,
      )
      const probe = await probeCanonicalClip(
        outputPath,
        { fpsNum: program.fpsNum, fpsDen: program.fpsDen },
        jobSignal,
      )
      const video = parseCanonicalClipProbe(
        probe.payload,
        selection.sourceSamples.length,
        probe.fallback,
      )
      const mappings = job.submission.keyPoints.map(point => {
        const ordinal = selection.keyPointOrdinals.get(point.id)
        const sourceSample = selection.resolvedKeyPointSamples.get(point.id)
        if (ordinal === undefined)
          throw new Error(`immutable key point ${point.id} has no selected source frame`)
        if (!sourceSample)
          throw new Error(`immutable key point ${point.id} has no resolved source sample`)
        return {
          submissionKeyPointId: point.id,
          sequenceIndex: point.sequenceIndex,
          markerKind: point.markerKind.toLowerCase(),
          isTerminal: point.isTerminal,
          captureEpochId: sourceSample.captureEpochId,
          sourcePts: sourceSample.sourcePts,
          captureTimeUs: sourceSample.captureTimeUs,
          captureFrameIndex: sourceSample.captureFrameIndex,
          ...mapClipKeyPoint(point.id, ordinal, video),
        }
      })
      const boundaryMappings = job.submission.boundaries.map(boundary => {
        const ordinal = selection.keyPointOrdinals.get(boundary.id)
        const sourceSample = selection.resolvedKeyPointSamples.get(boundary.id)
        if (ordinal === undefined)
          throw new Error(
            `immutable ${boundary.kind.toLowerCase()} boundary ${boundary.id} has no selected source frame`,
          )
        if (!sourceSample)
          throw new Error(
            `immutable ${boundary.kind.toLowerCase()} boundary ${boundary.id} has no resolved source sample`,
          )
        return {
          kind: boundary.kind.toLowerCase() as 'start' | 'end',
          captureEpochId: sourceSample.captureEpochId,
          sourcePts: sourceSample.sourcePts,
          captureTimeUs: sourceSample.captureTimeUs,
          captureFrameIndex: sourceSample.captureFrameIndex,
          ...mapClipKeyPoint(boundary.id, ordinal, video),
        }
      })
      const clipKey = `clips/${job.submissionId}/${job.id}.mp4`
      await ensureActive()
      const clipUpload = await uploadFile(
        storage.client,
        storage.rallyBucket,
        clipKey,
        outputPath,
        'video/mp4',
        { 'x-amz-meta-artifact-kind': 'canonical-clip' },
      )
      const aiKeyPoints = mappings.map(mapping => ({
        key_point_id: mapping.submissionKeyPointId,
        sequence_index: mapping.sequenceIndex,
        marker_kind: mapping.markerKind,
        is_terminal: mapping.isTerminal,
        clip_pts: mapping.clipPts.toString(),
        clip_time_us: mapping.clipTimeUs.toString(),
        clip_frame_index: mapping.clipFrameIndex.toString(),
      }))
      const aiBoundaries = boundaryMappings.map(mapping => ({
        kind: mapping.kind,
        clip_pts: mapping.clipPts.toString(),
        clip_time_us: mapping.clipTimeUs.toString(),
        clip_frame_index: mapping.clipFrameIndex.toString(),
      }))
      const frameMap = selection.sourceSamples.map((sample, ordinal) => ({
        capture_epoch_id: sample.captureEpochId,
        source_pts: sample.sourcePts.toString(),
        source_duration_pts: sample.durationPts.toString(),
        capture_time_us: sample.captureTimeUs.toString(),
        capture_frame_index: sample.captureFrameIndex.toString(),
        clip_pts: video.frames[ordinal]!.pts.toString(),
        clip_duration_pts: video.frames[ordinal]!.durationPts.toString(),
        clip_time_us: mapClipKeyPoint(`frame-${ordinal}`, ordinal, video).clipTimeUs.toString(),
        clip_frame_index: ordinal.toString(),
      }))
      const manifest = {
        schema_version: boundaryMappings.length ? '2.0.0' : '1.1.0',
        clip_job_id: job.id,
        submission_id: job.submissionId,
        requested_start_capture_us: job.requestedStartCaptureUs.toString(),
        requested_end_capture_us: job.requestedEndCaptureUs.toString(),
        actual_start_capture_us: actualStart.toString(),
        actual_end_capture_us: actualEnd.toString(),
        source_time_base: {
          num: selection.sourceTimeBase.num.toString(),
          den: selection.sourceTimeBase.den.toString(),
        },
        video: {
          width: video.width,
          height: video.height,
          fps: video.fps,
          time_base: video.timeBase,
          total_frames: video.totalFrames.toString(),
          duration_us: video.durationUs.toString(),
          has_audio: video.hasAudio,
        },
        frame_map: frameMap,
        boundaries: boundaryMappings.map(mapping => ({
          kind: mapping.kind,
          capture_epoch_id: mapping.captureEpochId,
          source_pts: mapping.sourcePts.toString(),
          capture_time_us: mapping.captureTimeUs.toString(),
          capture_frame_index: mapping.captureFrameIndex.toString(),
          clip_pts: mapping.clipPts.toString(),
          clip_time_us: mapping.clipTimeUs.toString(),
          clip_frame_index: mapping.clipFrameIndex.toString(),
        })),
        key_points: mappings.map(mapping => ({
          key_point_id: mapping.submissionKeyPointId,
          sequence_index: mapping.sequenceIndex,
          marker_kind: mapping.markerKind,
          is_terminal: mapping.isTerminal,
          capture_epoch_id: mapping.captureEpochId,
          source_pts: mapping.sourcePts.toString(),
          source_time_base: {
            num: selection.sourceTimeBase.num.toString(),
            den: selection.sourceTimeBase.den.toString(),
          },
          capture_time_us: mapping.captureTimeUs.toString(),
          capture_frame_index: mapping.captureFrameIndex.toString(),
          clip_pts: mapping.clipPts.toString(),
          clip_time_us: mapping.clipTimeUs.toString(),
          clip_frame_index: mapping.clipFrameIndex.toString(),
        })),
      }
      const manifestPath = join(directory, 'timing-manifest.json')
      await writeFile(manifestPath, `${stableJson(manifest)}\n`, 'utf8')
      const manifestKey = `clips/${job.submissionId}/${job.id}.timing.json`
      const manifestUpload = await uploadFile(
        storage.client,
        storage.rallyBucket,
        manifestKey,
        manifestPath,
        'application/json',
        {
          'x-amz-meta-artifact-kind': 'timing-manifest',
          'x-amz-meta-internal-schema-version': manifest.schema_version,
        },
      )

      await database.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "ClipJob" WHERE id = ${job.id}::uuid FOR UPDATE`
        const current = await tx.clipJob.findUnique({
          where: { id: job.id },
          select: { status: true },
        })
        if (!current || current.status !== JobStatus.RUNNING)
          throw new Error('PROCESSING_CANCELLED')
        const clipAsset = await tx.mediaAsset.create({
          data: {
            kind: MediaAssetKind.CANONICAL_CLIP,
            bucket: storage.rallyBucket,
            objectKey: clipKey,
            contentType: 'video/mp4',
            byteLength: clipUpload.byteLength,
            sha256: clipUpload.sha256,
            internalSchemaVersion: '1.0.0',
            state: 'READY',
            readyAt: new Date(),
          },
        })
        const timingAsset = await tx.mediaAsset.create({
          data: {
            kind: MediaAssetKind.TIMING_MANIFEST,
            bucket: storage.rallyBucket,
            objectKey: manifestKey,
            contentType: 'application/json',
            byteLength: manifestUpload.byteLength,
            sha256: manifestUpload.sha256,
            internalSchemaVersion: manifest.schema_version,
            state: 'READY',
            readyAt: new Date(),
          },
        })
        await tx.clipKeyPointMapping.createMany({
          data: mappings.map(mapping => ({
            clipJobId: job.id,
            submissionKeyPointId: mapping.submissionKeyPointId,
            clipPts: mapping.clipPts,
            clipTimeUs: mapping.clipTimeUs,
            clipFrameIndex: mapping.clipFrameIndex,
          })),
        })
        await tx.clipJob.update({
          where: { id: job.id },
          data: {
            status: JobStatus.COMPLETED,
            actualStartCaptureUs: actualStart,
            actualEndCaptureUs: actualEnd,
            clipAssetId: clipAsset.id,
            timingManifestAssetId: timingAsset.id,
            leasedUntil: null,
            completedAt: new Date(),
          },
        })
        const aiJobId = randomUUID()
        const token = callbackToken(callbackSecret, aiJobId)
        const expiresAt = new Date(Date.now() + 24 * 60 * 60_000)
        if (aiBoundaries.length !== 2)
          throw new Error('AnalysisData Job 3.0 requires immutable start and end boundaries')
        const jobSchemaVersion = AI_JOB_SCHEMA_VERSION
        const basePayload = {
          schema_version: jobSchemaVersion,
          ai_job_id: aiJobId,
          rally_submission_id: job.submissionId,
          rally_id: job.submission.rallyId,
          match_id: job.submission.rally.matchId,
          annotation_revision: job.submission.annotationRevision.toString(),
          clip: {
            clip_asset_id: clipAsset.id,
            sha256: clipUpload.sha256,
            byte_length: clipUpload.byteLength.toString(),
            content_type: 'video/mp4',
            video: manifest.video,
          },
          boundaries: aiBoundaries,
          key_points: aiKeyPoints,
          outcome: {
            score_resolution: job.submission.scoreResolutionState.toLowerCase(),
            scoring_court_side: job.submission.scoringCourtSide?.toLowerCase() ?? null,
          },
          analysis_plan: {
            mode: 'full',
            modules: { court: 'run', tracking: 'run', reid: 'run', contacts: 'run' },
            source_analysis_data: null,
            preserve_manual_corrections: true,
          },
        }
        const providerJobId = randomUUID()
        const court = await lockedCourt(tx, {
          matchId: job.submission.rally.matchId,
          captureSessionId: program.captureSessionId,
          atUs: actualStart,
        })
        const providerPayload = {
          schema_version: '1.0.0',
          provider_job_id: providerJobId,
          ai_job_id: aiJobId,
          rally_submission_id: job.submissionId,
          rally_id: job.submission.rallyId,
          match_id: job.submission.rally.matchId,
          annotation_revision: job.submission.annotationRevision.toString(),
          clip: {
            clip_asset_id: clipAsset.id,
            video: manifest.video,
          },
          boundaries: aiBoundaries,
          key_points: aiKeyPoints,
          outcome: {
            score_resolution: job.submission.scoreResolutionState.toLowerCase(),
            scoring_court_side: job.submission.scoringCourtSide?.toLowerCase() ?? null,
          },
          modules: {
            court: 'run',
            tracking: 'run',
            contacts: 'run',
            person_pose: 'run',
          },
          ...(court ? { court: { court_to_image: court } } : {}),
        }
        await tx.aiJob.create({
          data: {
            id: aiJobId,
            submissionId: job.submissionId,
            clipJobId: job.id,
            idempotencyKey: `volleyball-analysis-engine:${job.submissionId}:${job.id}`,
            requestPayload: basePayload,
            requestPayloadHash: sha256Hex(stableJson(basePayload)),
            jobSchemaVersion,
            callbackTokenHash: sha256Hex(token),
            callbackTokenExpiresAt: expiresAt,
            providerJobId,
            status: JobStatus.SUPERSEDED,
          },
        })
        await tx.providerJob.create({
          data: {
            id: providerJobId,
            workKind: ProviderWorkKind.ANALYSIS,
            idempotencyKey: `provider-analysis:${job.submissionId}:${job.id}`,
            requestSchemaVersion: '1.0.0',
            resultSchemaVersion: '1.0.0',
            requestPayload: providerPayload,
            requestPayloadHash: sha256Hex(stableJson(providerPayload)),
            callbackTokenHash: sha256Hex(token),
            callbackTokenExpiresAt: expiresAt,
            artifacts: {
              create: {
                mediaAssetId: clipAsset.id,
                direction: ProviderArtifactDirection.INPUT,
                artifactKind: 'CANONICAL_CLIP',
                ordinal: 0,
                required: true,
                schemaVersion: '1.0.0',
                sha256: clipUpload.sha256,
                byteLength: clipUpload.byteLength,
                contentType: 'video/mp4',
              },
            },
          },
        })
        await tx.rally.update({
          where: { id: job.submission.rallyId },
          data: { processingStatus: ProcessingStatus.AI_QUEUED },
        })
      })
      // The analysis is on its way already. Without this one a phone gets the clip itself.
      try {
        const smallPath = join(directory, 'small.mp4')
        await runCommand('ffmpeg', buildSmallClipFfmpegArgs(outputPath, smallPath), jobSignal)
        await uploadFile(
          storage.client,
          storage.rallyBucket,
          smallClipKey(clipKey),
          smallPath,
          'video/mp4',
          { 'x-amz-meta-artifact-kind': 'small-clip' },
        )
      } catch (error) {
        console.error('small clip not made', { clipJobId: job.id, error })
      }
      return true
    } catch (error) {
      if (
        !cancellation.signal.aborted &&
        !(error instanceof Error && error.message === 'PROCESSING_CANCELLED')
      ) {
        console.error('clip-worker job failed', { clipJobId: claimed.id, error })
        await database.$transaction(tx => failClipJob(tx, claimed.id, error))
      }
      return true
    } finally {
      clearInterval(cancellationMonitor)
      clearInterval(leaseRenewal)
      await rm(directory, { recursive: true, force: true })
    }
  }

  return createPollingLifecycle(processNext, {
    ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    onError: error => {
      console.error('clip-worker loop error', error)
      options.onError?.(error)
    },
    ...(options.disconnectOnStop === false ? {} : { disconnect: () => database.$disconnect() }),
  })
}
