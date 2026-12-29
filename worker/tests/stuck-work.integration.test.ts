import { randomUUID } from 'node:crypto'
import { db } from '@volleyball-monitoring/db'
import type { ProviderWorkKind } from '@volleyball-monitoring/db/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { claimClipJob } from '../src/roles/clip-worker.js'
import { createIdentityPreviewWorker } from '../src/roles/identity-preview-worker.js'
import { isStillWanted } from '../src/roles/provider-analysis-materializer.js'
import { createRallyScanWorker } from '../src/roles/rally-scan-worker.js'
import { scheduleReidAssociation } from '../src/roles/reid-association-worker.js'
import { createReidFeatureWorker } from '../src/roles/reid-feature-worker.js'
import type { WorkflowMinio } from '../src/workflow/minio.js'

const id = Object.fromEntries(
  ['user', 'left', 'right', 'match', 'set', 'side', 'capture', 'program', 'rally', 'sent'].map(
    name => [name, randomUUID()],
  ),
) as Record<string, string>
const reads = vi.fn(async () => {
  throw new Error('storage is away')
})
const storage = {
  client: { getObject: reads },
  analysisBucket: 'analysis',
  rallyBucket: 'rally',
} as unknown as WorkflowMinio

beforeAll(async () => {
  await db.user.create({ data: { id: id.user!, displayName: 'W', email: `${id.user}@w.local` } })
  await db.team.createMany({
    data: [
      { id: id.left!, name: 'Left', shortName: 'L' },
      { id: id.right!, name: 'Right', shortName: 'R' },
    ],
  })
  await db.match.create({
    data: {
      id: id.match!,
      title: 'Stuck',
      members: { create: { role: 'OPERATOR', userId: id.user! } },
    },
  })
  await db.matchSet.create({
    data: { id: id.set!, matchId: id.match!, setNumber: 1, status: 'LIVE' },
  })
  await db.courtSideAssignment.create({
    data: {
      id: id.side!,
      setId: id.set!,
      leftTeamId: id.left!,
      rightTeamId: id.right!,
      effectiveFromRallyOrdinal: 1,
    },
  })
  await db.captureSession.create({
    data: {
      id: id.capture!,
      matchId: id.match!,
      sourceKind: 'fixture',
      ingestPath: id.capture!,
      status: 'FINISHED',
      health: 'OFFLINE',
    },
  })
  await db.dvrProgram.create({
    data: {
      id: id.program!,
      captureSessionId: id.capture!,
      fpsNum: 30,
      fpsDen: 1,
      timeBaseNum: 1,
      timeBaseDen: 1_000_000,
      status: 'FINISHED',
    },
  })
  await db.rally.create({
    data: {
      id: id.rally!,
      matchId: id.match!,
      setId: id.set!,
      dvrProgramId: id.program!,
      sideAssignmentId: id.side!,
      ordinal: 1,
      displaySetNumber: 1,
      displayOrdinal: 1,
      annotationStatus: 'SUBMITTED',
      processingStatus: 'CLIPPING',
    },
  })
  await db.rallySubmission.create({
    data: {
      id: id.sent!,
      rallyId: id.rally!,
      annotationRevision: 1n,
      contentHash: 'a'.repeat(64),
      status: 'ACTIVE',
      scoreResolutionState: 'PENDING',
      leftTeamId: id.left!,
      rightTeamId: id.right!,
      sideAssignmentId: id.side!,
      clipPolicyVersion: 'test',
      clipPreRollUs: 0n,
      clipPostRollUs: 0n,
      submittedByUserId: id.user!,
    },
  })
  await db.rally.update({ where: { id: id.rally! }, data: { activeSubmissionId: id.sent! } })
})

const created: string[] = []
afterAll(async () => {
  await db.rallyScanRun.deleteMany({ where: { matchId: id.match! } })
  await db.providerJob.deleteMany({ where: { id: { in: created } } })
  await db.clipJob.deleteMany({ where: { submissionId: id.sent! } })
  await db.rally.update({ where: { id: id.rally! }, data: { activeSubmissionId: null } })
  await db.rallySubmission.deleteMany({ where: { rallyId: id.rally! } })
  await db.rally.deleteMany({ where: { matchId: id.match! } })
  await db.match.delete({ where: { id: id.match! } })
  await db.$disconnect()
})

async function finishedJob(
  workKind: ProviderWorkKind,
  at: { availableAt?: Date; completedAt?: Date },
) {
  const job = await db.providerJob.create({
    data: {
      workKind,
      status: 'COMPLETED',
      stage: 'completed',
      idempotencyKey: randomUUID(),
      requestSchemaVersion: '1.0.0',
      resultSchemaVersion: '1.0.0',
      requestPayload: {},
      requestPayloadHash: 'a'.repeat(64),
      callbackTokenHash: 'b'.repeat(64),
      callbackTokenExpiresAt: new Date(),
      completedAt: new Date(),
      ...at,
    },
  })
  created.push(job.id)
  return job.id
}
const jobOf = (jobId: string) => db.providerJob.findUniqueOrThrow({ where: { id: jobId } })

describe('work that nobody would finish any more', () => {
  it('ends a clip whose worker stopped during the last try, and tells the rally', async () => {
    const clip = await db.clipJob.create({
      data: {
        submissionId: id.sent!,
        status: 'RUNNING',
        idempotencyKey: randomUUID(),
        canonicalizationProfileVersion: 'v1',
        requestedStartCaptureUs: 0n,
        requestedEndCaptureUs: 1n,
        attemptCount: 40,
        maxAttempts: 40,
        leasedUntil: new Date(Date.now() - 1_000),
      },
    })
    expect(await claimClipJob(db)).toBeNull()
    expect(await db.clipJob.findUniqueOrThrow({ where: { id: clip.id } })).toMatchObject({
      status: 'FAILED',
      attemptCount: 40,
    })
    expect(await db.rally.findUniqueOrThrow({ where: { id: id.rally! } })).toMatchObject({
      processingStatus: 'FAILED',
    })
  })

  it('gives up a scan result that stays unreadable, so that the next piece can go on', async () => {
    const run = await db.rallyScanRun.create({
      data: {
        matchId: id.match!,
        dvrProgramId: id.program!,
        requestedByUserId: id.user!,
        recipeNamespace: 'test',
        live: true,
        status: 'RUNNING',
        startUs: 0n,
        endUs: 0n,
      },
    })
    const jobId = await finishedJob('RALLY_SCAN', { completedAt: new Date(Date.now() - 600_000) })
    const freshId = await finishedJob('RALLY_SCAN', {})
    for (const [ordinal, providerJobId] of [jobId, freshId].entries())
      await db.rallyScanChunk.create({
        data: { scanRunId: run.id, ordinal, coreStartUs: 0n, coreEndUs: 1n, providerJobId },
      })
    for (const providerJobId of [jobId, freshId]) {
      const asset = await db.mediaAsset.create({
        data: {
          kind: 'PROVIDER_ARTIFACT',
          bucket: 'analysis',
          objectKey: randomUUID(),
          contentType: 'application/json',
          byteLength: 10n,
          sha256: 'a'.repeat(64),
          state: 'READY',
        },
      })
      await db.providerJobArtifact.create({
        data: {
          providerJobId,
          mediaAssetId: asset.id,
          direction: 'OUTPUT',
          artifactKind: 'RALLY_SCAN_RESULT',
          ordinal: 0,
          schemaVersion: '1.0.0',
          sha256: 'a'.repeat(64),
          byteLength: 10n,
          contentType: 'application/json',
        },
      })
    }
    const worker = createRallyScanWorker(db, { storage, idleMs: 5, disconnectOnStop: false })
    await worker.start()
    await vi.waitFor(async () => expect((await jobOf(jobId)).status).toBe('FAILED'))
    await vi.waitFor(async () =>
      expect(await jobOf(freshId)).toMatchObject({
        status: 'COMPLETED',
        errorCode: 'RALLY_SCAN_MATERIALIZATION_RETRY',
      }),
    )
    await worker.stop()
  })

  it('leaves a result alone until it is time to try again', async () => {
    const later = new Date(Date.now() + 30_000)
    const waiting = [
      await finishedJob('REID_FEATURE_EXTRACTION', { availableAt: later }),
      await finishedJob('IDENTITY_PREVIEW_GENERATION', { availableAt: later }),
    ]
    const options = { storage, idleMs: 5, disconnectOnStop: false }
    const workers = [createReidFeatureWorker(db, options), createIdentityPreviewWorker(db, options)]
    for (const worker of workers) await worker.start()
    await new Promise(resolve => setTimeout(resolve, 150))
    for (const worker of workers) await worker.stop()
    for (const jobId of waiting) expect((await jobOf(jobId)).stage).toBe('completed')
    expect(await scheduleReidAssociation(db, storage)).toBe(false)
  })

  it('does not store the analysis of a version that was cancelled or replaced', async () => {
    expect(await db.$transaction(tx => isStillWanted(tx, id.sent!))).toBe(true)
    await db.rally.update({ where: { id: id.rally! }, data: { activeSubmissionId: null } })
    expect(await db.$transaction(tx => isStillWanted(tx, id.sent!))).toBe(false)
    await db.rally.update({ where: { id: id.rally! }, data: { activeSubmissionId: id.sent! } })
  })
})
