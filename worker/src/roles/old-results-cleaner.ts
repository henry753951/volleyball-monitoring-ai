import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  ArtifactState,
  CaptureStatus,
  JobStatus,
  MediaAssetKind,
} from '@volleyball-monitoring/db/client'
import { createWorkflowMinio, type WorkflowMinio } from '../workflow/minio.js'
import { createPollingLifecycle, type PollingLifecycle } from '../workflow/poller.js'

/** An analysis that a newer one replaced is kept this long, in case somebody asks what it said. */
const KEEP_MS = 7 * 24 * 60 * 60_000
const LOOK_EVERY_MS = 10 * 60_000
/** Everything an analysis leaves in the storage. Its rows stay: they are the history of the match. */
const KINDS = [
  MediaAssetKind.ANALYSIS_DATA,
  MediaAssetKind.PERSON_POSE_EVIDENCE,
  MediaAssetKind.IDENTITY_PREVIEW,
]

type Storage = Pick<WorkflowMinio, 'analysisBucket'> & {
  client: Pick<WorkflowMinio['client'], 'listObjectsV2' | 'removeObjects'>
}

/** Removes the files of one analysis that nothing shows any more; false when there is none. */
export async function cleanOldResult(
  database: PrismaClient,
  storage: Storage,
  now = new Date(),
): Promise<boolean> {
  // While a match is on, the disk belongs to it.
  const live = await database.captureSession.count({
    where: {
      status: { in: [CaptureStatus.LIVE, CaptureStatus.STARTING, CaptureStatus.STOPPING] },
    },
  })
  if (live) return false
  const run = await database.analysisRun.findFirst({
    where: {
      status: JobStatus.SUPERSEDED,
      supersededAt: { lt: new Date(now.getTime() - KEEP_MS) },
      rawAnalysisDataAsset: { is: { state: ArtifactState.READY } },
      projectedSubmissions: { none: { status: 'ACTIVE' } },
    },
    orderBy: { supersededAt: 'asc' },
    select: { id: true, rawAnalysisDataAssetId: true },
  })
  if (!run) return false
  const assets = await database.mediaAsset.findMany({
    where: {
      state: ArtifactState.READY,
      OR: [
        {
          kind: { in: KINDS },
          providerJobArtifacts: {
            some: { direction: 'OUTPUT', providerJob: { analysisRunId: run.id } },
          },
        },
        { analysisFrameChunks: { some: { analysisRunId: run.id } } },
      ],
    },
    select: { id: true, bucket: true, objectKey: true },
  })
  for (const bucket of new Set(assets.map(asset => asset.bucket)))
    await storage.client.removeObjects(
      bucket,
      assets.filter(asset => asset.bucket === bucket).map(asset => asset.objectKey),
    )
  const motion: string[] = []
  for (const version of ['v1', 'v2'])
    for await (const item of storage.client.listObjectsV2(
      storage.analysisBucket,
      `motion/${version}/${run.id}/`,
      true,
    ))
      if (item.name) motion.push(item.name)
  if (motion.length) await storage.client.removeObjects(storage.analysisBucket, motion)
  // The data of the run marks it as done, so after a crash it is simply cleaned once more.
  await database.mediaAsset.updateMany({
    where: { id: { in: [...assets.map(asset => asset.id), run.rawAnalysisDataAssetId!] } },
    data: { state: ArtifactState.DELETED, deletedAt: now },
  })
  return true
}

export function createOldResultsCleaner(
  database: PrismaClient,
  options: { onError?: (error: unknown) => void; storage?: WorkflowMinio } = {},
): PollingLifecycle {
  const storage = options.storage ?? createWorkflowMinio()
  return createPollingLifecycle(() => cleanOldResult(database, storage), {
    idleMs: LOOK_EVERY_MS,
    onError: error => {
      console.error('old-results-cleaner', error instanceof Error ? error.message : error)
      options.onError?.(error)
    },
  })
}
