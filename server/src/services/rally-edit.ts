import { createHash, randomUUID } from 'node:crypto'
import type { PrismaClient } from '@volleyball-monitoring/db'
import type { ResolvedMediaAnchor } from '@volleyball-monitoring/contracts'
import { UserRole } from '@volleyball-monitoring/db/client'
import { domainError } from '../graphql/errors.js'
import { NOT_PLAYED_BY_HAND, POINT_BY_HAND } from './canonical-match-projection.js'
import type { AnnotationCommandService } from './annotation-command.js'
import { cancelCorrectionDraft, createCorrectionDraft } from './correction-draft.js'

/** `pause`: it was no rally at all, so it has no number and no point. */
export type RallyPoint = 'left' | 'right' | 'none' | 'pause'
const EDIT_ROLES = new Set<UserRole>([
  UserRole.ADMIN,
  UserRole.OPERATOR,
  UserRole.ANNOTATOR,
  UserRole.COACH,
])

type Editor = { userId: string; role: UserRole; deviceSessionId: string }

async function loadEditable(database: PrismaClient, identity: Editor, rallyId: string) {
  if (!EDIT_ROLES.has(identity.role)) domainError('Not allowed to change rallies', 'FORBIDDEN')
  const rally = await database.rally.findFirst({
    where: {
      id: rallyId,
      voidedAt: null,
      ...(identity.role === UserRole.ADMIN
        ? {}
        : { match: { members: { some: { userId: identity.userId } } } }),
    },
    select: {
      id: true,
      matchId: true,
      annotationStatus: true,
      activeSubmission: {
        select: {
          id: true,
          scoreResolutionState: true,
          scoringCourtSide: true,
          boundaries: { select: { kind: true, captureTimeUs: true } },
        },
      },
      program: { select: { captureSessionId: true } },
    },
  })
  if (!rally?.activeSubmission) return domainError('Rally not found', 'NOT_FOUND')
  if (rally.annotationStatus !== 'SUBMITTED')
    return domainError('這球正在修改中，請先送出或取消草稿', 'BAD_USER_INPUT')
  return { ...rally, activeSubmission: rally.activeSubmission }
}
type EditableRally = Awaited<ReturnType<typeof loadEditable>>

/** Opens a new version, lets `change` alter it and submits it; on any error nothing stays behind. */
async function resubmit(
  database: PrismaClient,
  commands: Pick<AnnotationCommandService, 'apply'>,
  identity: Editor,
  rally: EditableRally,
  point: RallyPoint,
  change?: () => Promise<void>,
) {
  await createCorrectionDraft(database, rally.activeSubmission.id, identity)
  const send = async (kind: 'SET_RALLY_OUTCOME' | 'SUBMIT_RALLY', payload: object) => {
    const { annotationRevision } = await database.rally.findUniqueOrThrow({
      where: { id: rally.id },
      select: { annotationRevision: true },
    })
    const answer = await commands.apply(
      {
        schema_version: kind === 'SUBMIT_RALLY' ? '2.0.0' : '4.0.0',
        command_id: randomUUID(),
        room_id: `match:${rally.matchId}:capture:${rally.program.captureSessionId}`,
        base_revision: annotationRevision.toString(),
        rally_id: rally.id,
        kind,
        payload,
      } as Parameters<AnnotationCommandService['apply']>[0],
      identity,
    )
    if (answer.type !== 'command_ack')
      domainError(answer.message ?? '這球剛被別人改過，請再試一次', 'BAD_USER_INPUT')
  }
  try {
    await change?.()
    await send('SET_RALLY_OUTCOME', {
      score_resolution: point === 'none' || point === 'pause' ? 'unknown' : 'resolved',
      scoring_court_side: point === 'none' || point === 'pause' ? null : point,
    })
    await send('SUBMIT_RALLY', {})
  } catch (error) {
    await cancelCorrectionDraft(database, rally.id, identity).catch(() => undefined)
    throw error
  }
}

/** Gives a rally to one side at once, also while it is still being analysed. */
export async function setRallyPoint(
  database: PrismaClient,
  commands: Pick<AnnotationCommandService, 'apply'>,
  identity: Editor,
  input: { rallyId: string; point: RallyPoint },
) {
  const rally = await loadEditable(database, identity, input.rallyId)
  // Marked by hand from the start: the point is part of the submission, so it gets a new one.
  if (rally.activeSubmission.scoreResolutionState === 'RESOLVED')
    await resubmit(database, commands, identity, rally, input.point).then(async () => {
      if (input.point !== 'none' && input.point !== 'pause') return
      // The new submission is undecided. That a person said so has to stand with it.
      const { activeSubmissionId } = await database.rally.findUniqueOrThrow({
        where: { id: rally.id },
        select: { activeSubmissionId: true },
      })
      await database.rallySubmission.update({
        where: { id: activeSubmissionId! },
        data: {
          autoScoringCourtSide: null,
          autoScoringBasis: input.point === 'pause' ? NOT_PLAYED_BY_HAND : POINT_BY_HAND,
        },
      })
    })
  else
    await database.$transaction([
      database.rallySubmission.update({
        where: { id: rally.activeSubmission.id },
        data: {
          autoScoringCourtSide:
            input.point === 'left' ? 'LEFT' : input.point === 'right' ? 'RIGHT' : null,
          autoScoringBasis: input.point === 'pause' ? NOT_PLAYED_BY_HAND : POINT_BY_HAND,
        },
      }),
      database.rally.update({ where: { id: rally.id }, data: { updatedAt: new Date() } }),
    ])
  return rally
}

/** The exact frame at a time of the recording. */
export type ResolveFrame = (
  captureSessionId: string,
  captureTimeUs: bigint,
  viewer: { id: string; role: UserRole },
) => Promise<{ anchor: ResolvedMediaAnchor; cursor: object }>

const SHORTEST_RALLY_US = 1_000_000n

/** Moves the start or the end of a rally; the clip is cut and analysed again. */
export async function setRallyCut(
  database: PrismaClient,
  deps: { annotation: Pick<AnnotationCommandService, 'apply'>; resolveFrame: ResolveFrame },
  identity: Editor,
  input: { rallyId: string; edge: 'start' | 'end'; captureTimeUs: bigint },
) {
  const rally = await loadEditable(database, identity, input.rallyId)
  const { boundaries, scoreResolutionState, scoringCourtSide } = rally.activeSubmission
  const at = (kind: 'START' | 'END') =>
    boundaries.find(boundary => boundary.kind === kind)?.captureTimeUs
  const start = input.edge === 'start' ? input.captureTimeUs : at('START')
  const end = input.edge === 'end' ? input.captureTimeUs : at('END')
  if (start === undefined || end === undefined || end - start < SHORTEST_RALLY_US)
    return domainError('開頭必須在結尾之前至少一秒', 'BAD_USER_INPUT')
  // Missing footage must be known before anything changes.
  const { anchor, cursor } = await deps.resolveFrame(
    rally.program.captureSessionId,
    input.captureTimeUs,
    { id: identity.userId, role: identity.role },
  )
  const point =
    scoreResolutionState === 'RESOLVED' && scoringCourtSide
      ? scoringCourtSide === 'LEFT'
        ? 'left'
        : 'right'
      : 'none'
  await resubmit(database, deps.annotation, identity, rally, point, () =>
    database.$transaction(async tx => {
      const draft = await tx.rally.update({
        where: { id: rally.id },
        data: { annotationRevision: { increment: 1 } },
        select: { annotationRevision: true },
      })
      const time = BigInt(anchor.capture_time_us)
      await tx.rallyBoundary.update({
        where: {
          rallyId_kind: { rallyId: rally.id, kind: input.edge === 'start' ? 'START' : 'END' },
        },
        data: {
          captureEpochId: anchor.capture_epoch_id,
          captureFrameIndex: BigInt(anchor.capture_frame_index),
          captureTimeUs: time,
          sourcePts: BigInt(anchor.source_pts),
          timingPrecision: anchor.timing_precision.toUpperCase() as
            | 'FRAME_EXACT'
            | 'PTS_EXACT'
            | 'ESTIMATED',
          snapDistanceUs: anchor.snap_distance_us == null ? null : BigInt(anchor.snap_distance_us),
          originalPlaybackCursor: cursor,
          updatedByUserId: identity.userId,
        },
      })
      await tx.keyPoint.updateMany({
        where: {
          rallyId: rally.id,
          deletedAt: null,
          captureTimeUs: input.edge === 'start' ? { lt: time } : { gt: time },
        },
        data: { deletedAt: new Date() },
      })
      const payload = { edge: input.edge, capture_time_us: anchor.capture_time_us }
      await tx.annotationOperation.create({
        data: {
          baseRevision: draft.annotationRevision - 1n,
          resultRevision: draft.annotationRevision,
          clientMutationId: `move-cut:${randomUUID()}`,
          deviceSessionId: identity.deviceSessionId,
          operationKind: 'MOVE_RALLY_CUT',
          payload,
          payloadHash: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
          rallyId: rally.id,
          userId: identity.userId,
        },
      })
    }),
  )
  return rally
}
