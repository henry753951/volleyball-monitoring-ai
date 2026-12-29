import type { PrismaClient } from '@volleyball-monitoring/db'
import { JobStatus, Prisma, UserRole } from '@volleyball-monitoring/db/client'
import { segmentStartCaptureTimeUs } from '../domain/rally-display-order.js'
import type { AuthenticatedUser } from '../graphql/context.js'
import { domainError } from '../graphql/errors.js'
import type { MediaObjectLocation, MediaObjectRemover } from '../media/media-object-remover.js'
import { cancelAnalysisWork } from './analysis-work.js'
import { projectCanonicalMatch } from './canonical-match-projection.js'

const EDIT_ROLES = new Set<UserRole>([UserRole.ADMIN, UserRole.OPERATOR, UserRole.ANNOTATOR])
const ACTIVE_JOB_STATUSES = ['QUEUED', 'RUNNING'] as const
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

interface CleanupAsset extends MediaObjectLocation {
  byteLength: bigint | null
  id: string
}

export interface RallyDeleteReceipt {
  rallyId: string
  matchId: string
  abortedJobCount: number
  removedAssetCount: number
  removedBytes: string
  cleanupWarnings: string[]
}

export interface RallyPlacementResult {
  rallyId: string
  matchId: string
  displaySetNumber: number
  displayOrdinal: number
}

export interface RallyAdministrationDependencies {
  database: PrismaClient
  objectRemover?: MediaObjectRemover
  notifyMatchChanged?: (
    matchId: string,
    reason: 'rally_deleted' | 'rally_placement_updated',
  ) => void
}

type RallyPlacementReader = Pick<PrismaClient, 'courtSideSwapMarker' | 'matchSet' | 'rally'>

type RallyPlacementRow = {
  id: string
  boundaries: Array<{ captureTimeUs: bigint; kind: string }>
  keyPoints: Array<{ captureTimeUs: bigint; markerKind: string }>
  activeSubmission: null | {
    boundaries: Array<{ captureTimeUs: bigint; kind: string }>
    keyPoints: Array<{ captureTimeUs: bigint; markerKind: string }>
  }
}

/** Both cleanup paths remove the same immutable submission graph inside their
 * transaction, after removing jobs, analyses and score references. */
export async function purgeRallySubmissions(tx: Prisma.TransactionClient, submissionIds: string[]) {
  if (!submissionIds.length) return
  const ids = { in: submissionIds }
  const where = { submissionId: ids }
  await tx.rallySubmission.updateMany({
    data: { serviceKeyPointId: null, supersedesSubmissionId: null, terminalKeyPointId: null },
    where: { id: ids },
  })
  await tx.rallySubmissionBoundary.deleteMany({ where })
  await tx.rallySubmissionBallEvent.deleteMany({ where })
  await tx.rallySubmissionKeyPoint.deleteMany({ where })
  await tx.rallySubmission.deleteMany({ where: { id: ids } })
}

/** A corrected submission can reuse an earlier run. Unlink only records that
 * are being purged. References from a retained submission must block deletion. */
export async function purgeAnalysisRuns(
  tx: Prisma.TransactionClient,
  analysisRunIds: string[],
  submissionIds: string[],
) {
  if (!analysisRunIds.length) return
  await tx.rallySubmission.updateMany({
    data: { analysisSourceRunId: null },
    where: { id: { in: submissionIds }, analysisSourceRunId: { in: analysisRunIds } },
  })
  await tx.providerJob.updateMany({
    data: { analysisRunId: null },
    where: { analysisRunId: { in: analysisRunIds } },
  })
  await purgeAnalysisRunReidDependencies(tx, analysisRunIds)
  await tx.analysisRun.deleteMany({ where: { id: { in: analysisRunIds } } })
}

async function purgeAnalysisRunReidDependencies(
  tx: Prisma.TransactionClient,
  analysisRunIds: readonly string[],
) {
  if (!analysisRunIds.length) return

  const evidenceSetIds = (
    await tx.reidEvidenceSet.findMany({
      select: { id: true },
      where: { analysisRunId: { in: [...analysisRunIds] } },
    })
  ).map(row => row.id)
  const trackletIds = evidenceSetIds.length
    ? (
        await tx.reidTracklet.findMany({
          select: { id: true },
          where: { evidenceSetId: { in: evidenceSetIds } },
        })
      ).map(row => row.id)
    : []
  const correctionIds = (
    await tx.reidIdentityCorrection.findMany({
      select: { id: true },
      where: { analysisRunId: { in: [...analysisRunIds] } },
    })
  ).map(row => row.id)
  const assignmentRevisionIds = (
    await tx.reidAssignmentRevision.findMany({
      select: { id: true },
      where: { analysisRunId: { in: [...analysisRunIds] } },
    })
  ).map(row => row.id)
  const membershipIds = trackletIds.length
    ? (
        await tx.reidEvidenceMembership.findMany({
          select: { id: true },
          where: { trackletId: { in: trackletIds } },
        })
      ).map(row => row.id)
    : []
  const associationRunIds = evidenceSetIds.length
    ? (
        await tx.reidAssociationRun.findMany({
          select: { id: true },
          where: { evidenceSetId: { in: evidenceSetIds } },
        })
      ).map(row => row.id)
    : []

  if (membershipIds.length) {
    await tx.reidEvidenceMembership.updateMany({
      data: { supersedesMembershipId: null },
      where: { supersedesMembershipId: { in: membershipIds } },
    })
  }
  if (assignmentRevisionIds.length) {
    await tx.reidAssignmentRevision.updateMany({
      data: { supersedesRevisionId: null },
      where: { supersedesRevisionId: { in: assignmentRevisionIds } },
    })
  }
  if (associationRunIds.length) {
    await tx.reidAssociationRun.updateMany({
      data: { supersededByRunId: null },
      where: { supersededByRunId: { in: associationRunIds } },
    })
  }
  if (evidenceSetIds.length) {
    await tx.reidEvidenceSet.updateMany({
      data: { supersededByEvidenceSetId: null },
      where: { supersededByEvidenceSetId: { in: evidenceSetIds } },
    })
  }
  if (correctionIds.length) {
    await tx.reidGidRosterBindingRevision.updateMany({
      data: { correctionId: null },
      where: { correctionId: { in: correctionIds } },
    })
    await tx.reidEvidenceMembership.updateMany({
      data: { correctionId: null },
      where: {
        correctionId: { in: correctionIds },
        ...(membershipIds.length ? { id: { notIn: membershipIds } } : {}),
      },
    })
    await tx.reidAssignmentRevision.updateMany({
      data: { correctionId: null },
      where: {
        correctionId: { in: correctionIds },
        ...(assignmentRevisionIds.length ? { id: { notIn: assignmentRevisionIds } } : {}),
      },
    })
  }

  await tx.reidActiveProjection.deleteMany({
    where: { analysisRunId: { in: [...analysisRunIds] } },
  })
  await tx.reidJerseySuggestionRun.deleteMany({
    where: { analysisRunId: { in: [...analysisRunIds] } },
  })
  if (associationRunIds.length)
    await tx.reidAssociationRun.deleteMany({ where: { id: { in: associationRunIds } } })
  await tx.reidAssociationRerunRequest.deleteMany({
    where: { analysisRunId: { in: [...analysisRunIds] } },
  })
  if (membershipIds.length)
    await tx.reidEvidenceMembership.deleteMany({ where: { id: { in: membershipIds } } })
  if (assignmentRevisionIds.length)
    await tx.reidAssignmentRevision.deleteMany({
      where: { id: { in: assignmentRevisionIds } },
    })
  if (correctionIds.length)
    await tx.reidIdentityCorrection.deleteMany({ where: { id: { in: correctionIds } } })
  await tx.reidFeatureRebuildRequest.deleteMany({
    where: { analysisRunId: { in: [...analysisRunIds] } },
  })
  if (evidenceSetIds.length)
    await tx.reidEvidenceSet.deleteMany({ where: { id: { in: evidenceSetIds } } })
}

function json(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue
}

function requireUuid(value: string, name: string): string {
  if (!UUID.test(value)) domainError(`${name} must be a UUID`, 'BAD_USER_INPUT')
  return value.toLowerCase()
}

async function authorizeRally(database: PrismaClient, actor: AuthenticatedUser, rallyId: string) {
  if (!EDIT_ROLES.has(actor.role)) domainError('Insufficient role', 'FORBIDDEN')
  const rally = await database.rally.findFirst({
    select: { id: true, matchId: true },
    where: {
      id: rallyId,
      ...(actor.role === UserRole.ADMIN
        ? {}
        : {
            match: { members: { some: { userId: actor.id, role: { in: [...EDIT_ROLES] } } } },
          }),
    },
  })
  if (!rally) domainError('Rally was not found', 'NOT_FOUND')
  return rally
}

async function getDerivedRallyDisplayPlacement(
  database: RallyPlacementReader,
  matchId: string,
  rallyId: string,
) {
  const [sets, rallies, courtSideBoundaries] = await Promise.all([
    database.matchSet.findMany({
      where: { matchId },
      select: {
        id: true,
        setNumber: true,
        status: true,
        winningTeamId: true,
        winningRallyId: true,
      },
    }),
    database.rally.findMany({
      where: { matchId, voidedAt: null },
      select: {
        id: true,
        ordinal: true,
        createdAt: true,
        set: { select: { setNumber: true } },
        boundaries: {
          where: { kind: 'START' },
          orderBy: [{ captureTimeUs: 'asc' }, { id: 'asc' }],
          take: 1,
          select: { captureTimeUs: true, kind: true },
        },
        keyPoints: {
          where: { deletedAt: null },
          orderBy: [{ captureTimeUs: 'asc' }, { captureFrameIndex: 'asc' }, { id: 'asc' }],
          select: { captureTimeUs: true, markerKind: true },
        },
        activeSubmission: {
          select: {
            boundaries: {
              where: { kind: 'START' },
              orderBy: [{ captureTimeUs: 'asc' }, { id: 'asc' }],
              take: 1,
              select: { captureTimeUs: true, kind: true },
            },
            keyPoints: {
              orderBy: [{ captureTimeUs: 'asc' }, { captureFrameIndex: 'asc' }, { id: 'asc' }],
              select: { captureTimeUs: true, markerKind: true },
            },
          },
        },
      },
    }),
    database.courtSideSwapMarker.findMany({
      where: { matchId },
      select: {
        id: true,
        effectiveRallyId: true,
        leftTeamId: true,
        rightTeamId: true,
      },
    }),
  ])
  const projection = projectCanonicalMatch({
    sets,
    courtSideBoundaries,
    segments: (
      rallies as Array<
        RallyPlacementRow & {
          ordinal: number
          createdAt: Date
          set: { setNumber: number }
        }
      >
    ).map(rally => ({
      id: rally.id,
      rawSetNumber: rally.set.setNumber,
      rawOrdinal: rally.ordinal,
      startCaptureTimeUs:
        segmentStartCaptureTimeUs(rally) ?? segmentStartCaptureTimeUs(rally.activeSubmission ?? {}),
      createdAt: rally.createdAt,
      submitted: Boolean(rally.activeSubmission),
    })),
  })
  const segment = projection.segmentById.get(rallyId)
  return { displayOrdinal: segment?.ordinal ?? 1, displaySetNumber: segment?.setNumber ?? 1 }
}

export async function getDerivedRallyDisplayOrdinal(
  database: RallyPlacementReader,
  matchId: string,
  rallyId: string,
): Promise<number> {
  return (await getDerivedRallyDisplayPlacement(database, matchId, rallyId)).displayOrdinal
}

export async function updateRallyDisplayPlacement(
  actor: AuthenticatedUser,
  input: { rallyId: string; setNumber: number; ordinal: number },
  dependencies: RallyAdministrationDependencies,
): Promise<RallyPlacementResult> {
  const rallyId = requireUuid(input.rallyId, 'rallyId')
  if (!Number.isInteger(input.setNumber) || input.setNumber < 1 || input.setNumber > 99) {
    domainError('Set number must be between 1 and 99', 'BAD_USER_INPUT')
  }
  // Keep ordinal in the existing GraphQL input for backward compatibility,
  // but never trust it as placement authority. Capture order decides the value.
  if (!Number.isInteger(input.ordinal) || input.ordinal < 1 || input.ordinal > 999) {
    domainError('Rally ordinal must be between 1 and 999', 'BAD_USER_INPUT')
  }
  const authorized = await authorizeRally(dependencies.database, actor, rallyId)
  const result = await dependencies.database.$transaction(
    async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authorized.matchId}))`
      const setExists = await tx.matchSet.count({
        where: { matchId: authorized.matchId, setNumber: input.setNumber },
      })
      if (!setExists) domainError('The selected set does not exist', 'BAD_USER_INPUT')
      const updated = await tx.rally.update({
        data: { displaySetNumber: input.setNumber },
        select: { id: true, matchId: true },
        where: { id: rallyId },
      })
      const placement = await getDerivedRallyDisplayPlacement(tx, authorized.matchId, rallyId)
      return {
        ...placement,
        matchId: updated.matchId,
        rallyId: updated.id,
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  )
  dependencies.notifyMatchChanged?.(result.matchId, 'rally_placement_updated')
  return result
}

async function purgeRallyWithMedia(
  actor: AuthenticatedUser,
  rawRallyId: string,
  dependencies: RallyAdministrationDependencies,
  preserveAsDraft: boolean,
): Promise<RallyDeleteReceipt> {
  const rallyId = requireUuid(rawRallyId, 'rallyId')
  const authorized = await authorizeRally(dependencies.database, actor, rallyId)
  const transactionResult = await dependencies.database.$transaction(
    async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${authorized.matchId}))`
      await tx.$queryRaw`SELECT id FROM "Rally" WHERE id = ${rallyId}::uuid FOR UPDATE`
      const rally = await tx.rally.findUnique({
        select: {
          id: true,
          matchId: true,
          setId: true,
          dvrProgramId: true,
          sideAssignmentId: true,
          sideAssignmentReversed: true,
          ordinal: true,
          annotationRevision: true,
          displaySetNumber: true,
          displayOrdinal: true,
          boundaries: {
            select: {
              id: true,
              kind: true,
              captureEpochId: true,
              sourcePts: true,
              captureTimeUs: true,
              captureFrameIndex: true,
              timingPrecision: true,
              originalPlaybackCursor: true,
              snapDistanceUs: true,
              createdByUserId: true,
              updatedByUserId: true,
              deviceSessionId: true,
            },
          },
          keyPoints: {
            where: { deletedAt: null },
            orderBy: { sequenceIndex: 'asc' },
            select: {
              id: true,
              captureEpochId: true,
              sequenceIndex: true,
              markerKind: true,
              isTerminal: true,
              sourcePts: true,
              captureTimeUs: true,
              captureFrameIndex: true,
              timingPrecision: true,
              originalPlaybackCursor: true,
              snapDistanceUs: true,
              possibleDuplicate: true,
              createdByUserId: true,
              updatedByUserId: true,
              deviceSessionId: true,
              ballEvent: {
                select: {
                  id: true,
                  kind: true,
                  result: true,
                  serveStyle: true,
                  semanticSource: true,
                  kindLocked: true,
                  resultLocked: true,
                  actorRosterEntryId: true,
                },
              },
            },
          },
          submissions: { select: { id: true } },
        },
        where: { id: rallyId },
      })
      if (!rally) domainError('Rally was not found', 'NOT_FOUND')
      // Resolve the media set only after locking the Rally. Querying it before the
      // transaction allowed a just-finished worker callback to attach an artifact
      // between discovery and deletion, leaving an orphaned object behind.
      const assets = (await tx.mediaAsset.findMany({
        select: { bucket: true, byteLength: true, id: true, objectKey: true },
        where: {
          OR: [
            { clipOutputs: { some: { submission: { rallyId } } } },
            { clipTimingManifests: { some: { submission: { rallyId } } } },
            { analysisDataRaw: { some: { submission: { rallyId } } } },
            { analysisArtifacts: { some: { analysisRun: { submission: { rallyId } } } } },
            {
              analysisFrameChunks: {
                some: { manifest: { analysisRun: { submission: { rallyId } } } },
              },
            },
            {
              providerJobArtifacts: {
                some: { providerJob: { analysisRun: { submission: { rallyId } } } },
              },
            },
          ],
        },
      })) as CleanupAsset[]
      const submissionIds = rally.submissions.map(submission => submission.id)
      const clipJobIds = submissionIds.length
        ? (
            await tx.clipJob.findMany({
              select: { id: true },
              where: { submissionId: { in: submissionIds } },
            })
          ).map(job => job.id)
        : []
      const aiJobs = submissionIds.length
        ? await tx.aiJob.findMany({
            select: { deliveryId: true, id: true, providerInstanceId: true, status: true },
            where: { submissionId: { in: submissionIds } },
          })
        : []
      const analysisRunIds = submissionIds.length
        ? (
            await tx.analysisRun.findMany({
              select: { id: true },
              where: { submissionId: { in: submissionIds } },
            })
          ).map(run => run.id)
        : []
      const providerJobIds = analysisRunIds.length
        ? (
            await tx.providerJob.findMany({
              select: { id: true },
              where: { analysisRunId: { in: analysisRunIds } },
            })
          ).map(job => job.id)
        : []
      const ledgerEntries = submissionIds.length
        ? await tx.scoreLedgerEntry.findMany({
            select: { id: true, leftDelta: true, rightDelta: true },
            where: {
              OR: [
                { submissionId: { in: submissionIds } },
                { supersededSubmissionId: { in: submissionIds } },
              ],
            },
          })
        : []

      const activeAiJobs = aiJobs.filter(job =>
        ACTIVE_JOB_STATUSES.includes(job.status as (typeof ACTIVE_JOB_STATUSES)[number]),
      )
      const obsoleteAggregateIds = [
        rally.id,
        ...submissionIds,
        ...clipJobIds,
        ...aiJobs.map(job => job.id),
        ...analysisRunIds,
      ]
      if (obsoleteAggregateIds.length)
        await tx.outboxEvent.deleteMany({ where: { aggregateId: { in: obsoleteAggregateIds } } })
      for (const job of activeAiJobs.filter(job => job.deliveryId && job.providerInstanceId)) {
        await tx.outboxEvent.create({
          data: {
            aggregateId: job.id,
            aggregateType: 'AiJob',
            dedupeKey: `ai-abort:purge:${job.id}`,
            eventType: 'ai.job_abort_requested.v1',
            payload: json({
              ai_job_id: job.id,
              delivery_id: job.deliveryId,
              provider_instance_id: job.providerInstanceId,
              rally_id: rally.id,
              reason: 'rally_deleted',
            }),
          },
        })
      }

      // Also what is still running and has no analysis yet.
      await cancelAnalysisWork(tx, submissionIds)
      await tx.rally.update({ data: { activeSubmissionId: null }, where: { id: rally.id } })
      if (analysisRunIds.length) {
        const providerCancellationAt = new Date()
        await tx.providerJob.updateMany({
          data: {
            callbackTokenExpiresAt: providerCancellationAt,
            cancelRequestedAt: providerCancellationAt,
            completedAt: providerCancellationAt,
            errorCode: 'ANALYSIS_DELETED',
            errorMessage: 'analysis deleted by annotator',
            leasedUntil: null,
            status: JobStatus.CANCELLED,
          },
          where: {
            analysisRunId: { in: analysisRunIds },
            status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          },
        })
        await purgeAnalysisRuns(tx, analysisRunIds, submissionIds)
      }
      if (aiJobs.length)
        await tx.aiJob.deleteMany({ where: { id: { in: aiJobs.map(job => job.id) } } })
      if (clipJobIds.length) await tx.clipJob.deleteMany({ where: { id: { in: clipJobIds } } })
      if (submissionIds.length) {
        await tx.pointAward.deleteMany({ where: { submissionId: { in: submissionIds } } })
        if (ledgerEntries.length)
          await tx.scoreLedgerEntry.deleteMany({
            where: { id: { in: ledgerEntries.map(entry => entry.id) } },
          })
        await purgeRallySubmissions(tx, submissionIds)
      }
      await tx.annotationOperation.deleteMany({ where: { rallyId: rally.id } })
      await tx.annotationCommandReceipt.deleteMany({ where: { rallyId: rally.id } })
      const sideChange = await tx.courtSideSwapMarker.findUnique({
        where: { effectiveRallyId: rally.id },
      })
      await tx.rally.delete({ where: { id: rally.id } })
      // The teams still changed sides there: the change goes on with the next rally.
      if (sideChange && !preserveAsDraft) {
        const start = rally.boundaries.find(boundary => boundary.kind === 'START')?.captureTimeUs
        const next =
          start === undefined
            ? null
            : await tx.rallyBoundary.findFirst({
                where: {
                  kind: 'START',
                  captureTimeUs: { gt: start },
                  rally: { matchId: rally.matchId, voidedAt: null },
                },
                orderBy: { captureTimeUs: 'asc' },
                select: { rallyId: true, rally: { select: { courtSideSwapMarker: true } } },
              })
        if (next && !next.rally.courtSideSwapMarker)
          await tx.courtSideSwapMarker.create({
            data: { ...sideChange, effectiveRallyId: next.rallyId },
          })
      }

      const leftDelta = ledgerEntries.reduce((sum, entry) => sum + entry.leftDelta, 0)
      const rightDelta = ledgerEntries.reduce((sum, entry) => sum + entry.rightDelta, 0)
      if (leftDelta !== 0 || rightDelta !== 0) {
        const set = await tx.matchSet.findUniqueOrThrow({ where: { id: rally.setId } })
        await tx.matchSet.update({
          data: {
            leftScore: Math.max(0, set.leftScore - leftDelta),
            rightScore: Math.max(0, set.rightScore - rightDelta),
            scoreRevision: { increment: 1 },
          },
          where: { id: set.id },
        })
      }
      if (preserveAsDraft) {
        await tx.rally.create({
          data: {
            id: rally.id,
            matchId: rally.matchId,
            setId: rally.setId,
            dvrProgramId: rally.dvrProgramId,
            sideAssignmentId: rally.sideAssignmentId,
            sideAssignmentReversed: rally.sideAssignmentReversed,
            ordinal: rally.ordinal,
            displaySetNumber: rally.displaySetNumber,
            displayOrdinal: rally.displayOrdinal,
            annotationRevision: rally.annotationRevision + 1n,
            annotationStatus: 'READY',
            processingStatus: 'IDLE',
            scoreResolutionState: 'PENDING',
            boundaries: {
              create: rally.boundaries.map(boundary => ({
                id: boundary.id,
                kind: boundary.kind,
                captureEpochId: boundary.captureEpochId,
                sourcePts: boundary.sourcePts,
                captureTimeUs: boundary.captureTimeUs,
                captureFrameIndex: boundary.captureFrameIndex,
                timingPrecision: boundary.timingPrecision,
                originalPlaybackCursor: json(boundary.originalPlaybackCursor),
                snapDistanceUs: boundary.snapDistanceUs,
                createdByUserId: boundary.createdByUserId,
                updatedByUserId: boundary.updatedByUserId,
                deviceSessionId: boundary.deviceSessionId,
              })),
            },
            keyPoints: {
              create: rally.keyPoints.map(point => ({
                id: point.id,
                captureEpochId: point.captureEpochId,
                sequenceIndex: point.sequenceIndex,
                markerKind: point.markerKind,
                isTerminal: point.isTerminal,
                sourcePts: point.sourcePts,
                captureTimeUs: point.captureTimeUs,
                captureFrameIndex: point.captureFrameIndex,
                timingPrecision: point.timingPrecision,
                originalPlaybackCursor: json(point.originalPlaybackCursor),
                snapDistanceUs: point.snapDistanceUs,
                possibleDuplicate: point.possibleDuplicate,
                createdByUserId: point.createdByUserId,
                updatedByUserId: point.updatedByUserId,
                deviceSessionId: point.deviceSessionId,
                ...(point.ballEvent
                  ? {
                      ballEvent: {
                        create: {
                          id: point.ballEvent.id,
                          kind: point.ballEvent.kind,
                          result: point.ballEvent.result,
                          serveStyle: point.ballEvent.serveStyle ?? null,
                          semanticSource: point.ballEvent.semanticSource,
                          kindLocked: point.ballEvent.kindLocked,
                          resultLocked: point.ballEvent.resultLocked,
                          actorRosterEntryId: point.ballEvent.actorRosterEntryId,
                        },
                      },
                    }
                  : {}),
              })),
            },
          },
        })
        if (sideChange) await tx.courtSideSwapMarker.create({ data: sideChange })
      }
      if (assets.length) {
        const assetIds = assets.map(asset => asset.id)
        if (providerJobIds.length)
          await tx.providerJobArtifact.deleteMany({
            where: {
              mediaAssetId: { in: assetIds },
              providerJobId: { in: providerJobIds },
            },
          })
        await tx.mediaAsset.deleteMany({
          where: {
            id: { in: assetIds },
            analysisArtifacts: { none: {} },
            analysisEvidenceBundles: { none: {} },
            analysisEvidenceCrops: { none: {} },
            analysisDataRaw: { none: {} },
            clipOutputs: { none: {} },
            clipTimingManifests: { none: {} },
            dvrInitSegments: { none: {} },
            dvrMediaSegments: { none: {} },
            dvrSampleIndexSegments: { none: {} },
            analysisFrameChunks: { none: {} },
            highlightExportOutputs: { none: {} },
            personPoseChunks: { none: {} },
            personPoseManifests: { none: {} },
            providerJobArtifacts: { none: {} },
            reidAssociationResults: { none: {} },
            reidBankManifests: { none: {} },
            reidDescriptorBundles: { none: {} },
            reidFeatureResults: { none: {} },
            reidJerseyMontages: { none: {} },
            reidPreviewAssets: { none: {} },
          },
        })
      }
      return { abortedJobCount: activeAiJobs.length, assets, matchId: rally.matchId }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  )

  const { assets } = transactionResult
  const retained = assets.length
    ? new Set(
        (
          await dependencies.database.mediaAsset.findMany({
            select: { id: true },
            where: { id: { in: assets.map(asset => asset.id) } },
          })
        ).map(asset => asset.id),
      )
    : new Set<string>()
  const removedAssets = assets.filter(asset => !retained.has(asset.id))
  const cleanupWarnings: string[] = []
  if (dependencies.objectRemover) {
    for (const asset of removedAssets) {
      try {
        await dependencies.objectRemover(asset)
      } catch {
        cleanupWarnings.push(`物件儲存清理失敗：${asset.bucket}/${asset.objectKey}`)
      }
    }
  } else if (removedAssets.length) cleanupWarnings.push('物件儲存清理未設定')

  dependencies.notifyMatchChanged?.(transactionResult.matchId, 'rally_deleted')
  return {
    abortedJobCount: transactionResult.abortedJobCount,
    cleanupWarnings,
    matchId: transactionResult.matchId,
    rallyId,
    removedAssetCount: removedAssets.length,
    removedBytes: removedAssets
      .reduce((sum, asset) => sum + (asset.byteLength ?? 0n), 0n)
      .toString(),
  }
}

export function deleteRallyWithMedia(
  actor: AuthenticatedUser,
  rawRallyId: string,
  dependencies: RallyAdministrationDependencies,
) {
  return purgeRallyWithMedia(actor, rawRallyId, dependencies, false)
}

export function deleteRallyAnalysisWithMedia(
  actor: AuthenticatedUser,
  rawRallyId: string,
  dependencies: RallyAdministrationDependencies,
) {
  return purgeRallyWithMedia(actor, rawRallyId, dependencies, true)
}
