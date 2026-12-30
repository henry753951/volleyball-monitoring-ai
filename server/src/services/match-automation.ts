import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  JobStatus,
  Prisma,
  RallyProposalStatus,
  UserRole,
  type AnnotationStatus,
  type ProcessingStatus,
} from '@volleyball-monitoring/db/client'
import { GraphQLError } from 'graphql'
import {
  detectSideChanges,
  inferOutcomes,
  piecesNotPlayed,
  playedRallies,
  layoutFromChanges,
  setsWithoutChange,
  setWinnerSide,
  type Outcome,
  type OutcomeRally,
  type Side,
  type TeamLook,
} from '../domain/rally-outcome.js'
import { seenServe, withSeenServes, type SeenServe } from '../domain/seen-serves.js'
import { readRallySigns, wasPlayed, type RallySigns } from '../domain/rally-signs.js'
import {
  loadCanonicalMatchProjection,
  isDecidedByHand,
  NOT_PLAYED,
  NOT_PLAYED_BY_HAND,
  POINT_BY_HAND,
  withMissed,
  type CanonicalMatchProjection,
} from './canonical-match-projection.js'
import { resolveEffectiveContactFrame } from './effective-contact-frame.js'
import { findHallCourts } from './hall-court.js'
import { nameByNumbers, newJerseyNameMemory } from './jersey-names.js'
import {
  acceptRallyProposals,
  followCaptures,
  proposalUuid,
  type AcceptRallyProposalDependencies,
} from './rally-scan.js'

export const MATCH_AUTOMATION_INTERVAL_MS = 3_000
/** Every rally of a live match waits for this twice: to be looked for and to be cut out. */
const FOLLOW_INTERVAL_MS = 1_000
/** After a failed read or a database error the same work waits this long. */
const RETRY_MS = 30_000
const ACCEPT_TRIES = 5
/** Short tracks are often passers-by and say little about a team's shirt. */
const MINIMUM_LOOK_FRAMES = 60
const MINIMUM_LOOK_PLAYERS = 3
const LOOK_MODEL = 'sports-osnet/x1/v1'
const ACCEPT_BATCH = 20
/** A rally in one of these states without an analysis will not get one by itself. */
const NO_ANALYSIS_COMES = new Set<ProcessingStatus>(['IDLE', 'COMPLETED', 'FAILED', 'CANCELLED'])
const MAXIMUM_ANALYSIS_BYTES = 128 * 1024 * 1024

export interface MatchAutomationDependencies extends AcceptRallyProposalDependencies {
  database: PrismaClient
  /** The provider's own JSON of one analysis; only read when nothing better is known. */
  readAnalysisDomain(asset: { bucket: string; objectKey: string }): Promise<unknown>
  /** A stored answer that is plain JSON. */
  readJson(asset: { bucket: string; objectKey: string }): Promise<unknown>
  publish(matchId: string): void
  onError(error: unknown, matchId: string | null): void
}

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const OUTCOME_OPERATIONS = [
  'MOVE_RALLY_CUT',
  'SET_RALLY_OUTCOME',
  'CLOSE_RALLY',
  'CREATE_CORRECTION_DRAFT',
  'CANCEL_CORRECTION_DRAFT',
]

/** The last result a person chose; what was chosen in a cancelled correction does not count. */
export function lastChosenOutcome(
  operations: readonly { operationKind: string; payload: unknown }[],
) {
  let chosen: unknown = null
  let beforeCorrection: unknown = null
  let cutMoved = false
  for (const operation of operations) {
    if (operation.operationKind === 'MOVE_RALLY_CUT') cutMoved = true
    else if (operation.operationKind === 'CREATE_CORRECTION_DRAFT') beforeCorrection = chosen
    else if (operation.operationKind === 'CANCEL_CORRECTION_DRAFT') chosen = beforeCorrection
    else {
      const resolution = record(operation.payload)?.score_resolution ?? null
      // Moving a cut submits the rally again; nobody said anything about its point then.
      chosen = cutMoved && resolution === 'unknown' ? beforeCorrection : resolution
      cutMoved = false
    }
  }
  return chosen
}

function loadRallies(database: PrismaClient, matchId: string) {
  return database.rally.findMany({
    where: { matchId, activeSubmissionId: { not: null }, voidedAt: null },
    select: {
      id: true,
      dvrProgramId: true,
      scoreResolutionState: true,
      scoringTeamId: true,
      processingStatus: true,
      operations: {
        where: { operationKind: { in: OUTCOME_OPERATIONS } },
        orderBy: { resultRevision: 'asc' },
        select: { operationKind: true, payload: true },
      },
      program: {
        select: { fpsNum: true, fpsDen: true, captureSession: { select: { status: true } } },
      },
      activeSubmission: {
        select: {
          id: true,
          scoreResolutionState: true,
          autoScoringCourtSide: true,
          autoScoringBasis: true,
          boundaries: { select: { captureTimeUs: true } },
          ballEvents: { orderBy: { ordinal: 'asc' }, take: 1, select: { kind: true } },
          analysisRuns: {
            where: { status: JobStatus.COMPLETED },
            orderBy: { activatedAt: 'desc' },
            take: 1,
            select: automationRunSelect,
          },
          analysisSourceRun: { select: automationRunSelect },
        },
      },
    },
  })
}

const automationRunSelect = {
  id: true,
  rawAnalysisDataAsset: { select: { bucket: true, objectKey: true, byteLength: true } },
  analysisDataManifest: { select: { fpsNum: true, fpsDen: true } },
  contactEvents: {
    orderBy: { sequenceIndex: 'asc' },
    select: {
      keyPointId: true,
      anchorFrameIndex: true,
      resolvedFrameIndex: true,
      actors: {
        orderBy: { associationConfidence: { sort: 'desc', nulls: 'last' } },
        select: { trackId: true, courtX: true, action: true },
      },
    },
  },
  contactEdits: {
    select: { contactId: true, baseKeyPointId: true, frameIndex: true, deleted: true },
  },
  contactTimeCorrections: { select: { keyPointId: true, frameIndex: true } },
  contactActorCorrections: { select: { keyPointId: true, trackId: true } },
  hitKinds: { select: { contactId: true, kind: true } },
} satisfies Prisma.AnalysisRunSelect

type LoadedRally = Awaited<ReturnType<typeof loadRallies>>[number]
type Submission = NonNullable<LoadedRally['activeSubmission']>
const analysisOf = (submission: Submission) =>
  submission.analysisRuns[0] ?? submission.analysisSourceRun

type AutomationRun = NonNullable<ReturnType<typeof analysisOf>>

/** How many touches a rally has and what the first one was, with everything a person put right. */
export function reviewedTouches(
  run: Pick<
    AutomationRun,
    | 'contactEvents'
    | 'contactEdits'
    | 'contactTimeCorrections'
    | 'contactActorCorrections'
    | 'hitKinds'
  >,
) {
  const deleted = new Set(
    run.contactEdits.flatMap(edit => (edit.deleted ? [edit.baseKeyPointId ?? edit.contactId] : [])),
  )
  const moved = new Map(run.contactTimeCorrections.map(item => [item.keyPointId, item.frameIndex]))
  const named = new Map(run.contactActorCorrections.map(item => [item.keyPointId, item.trackId]))
  const touches = [
    ...run.contactEvents
      .filter(event => !deleted.has(event.keyPointId))
      .map(event => ({
        id: event.keyPointId,
        frame: resolveEffectiveContactFrame(event, moved),
        actor:
          (named.has(event.keyPointId)
            ? event.actors.find(actor => actor.trackId === named.get(event.keyPointId))
            : event.actors[0]) ?? null,
      })),
    ...run.contactEdits
      .filter(edit => !edit.baseKeyPointId && !edit.deleted)
      .map(edit => ({ id: edit.contactId, frame: edit.frameIndex, actor: null })),
  ].toSorted((a, b) => Number(a.frame - b.frame))
  const first = touches[0]
  const kind = run.hitKinds.find(item => item.contactId === first?.id)?.kind ?? null
  const label = record(first?.actor?.action)?.label
  return {
    count: touches.length,
    first: first
      ? {
          courtX: first.actor?.courtX ?? null,
          kind,
          isServe: kind ? kind === 'serve' : label === 'serving',
          isReception: kind ? kind === 'receive' : label === 'digging',
        }
      : null,
  }
}

/** The serves that the search for rallies saw, also of the rally that is being played. */
async function loadSeenServes(database: PrismaClient, matchId: string): Promise<SeenServe[]> {
  const runs = await database.rallyScanRun.findMany({
    where: { matchId },
    // What was looked at again counts more than what was seen before.
    orderBy: { createdAt: 'desc' },
    select: {
      dvrProgramId: true,
      live: true,
      status: true,
      openStartUs: true,
      openServingSide: true,
      proposals: {
        where: { servingSide: { not: null }, status: { not: RallyProposalStatus.DISMISSED } },
        select: { startUs: true, servingSide: true },
      },
    },
  })
  return runs.flatMap(run => [
    ...run.proposals.map(({ startUs, servingSide }) => ({
      programId: run.dvrProgramId,
      startUs,
      side: servingSide!,
    })),
    ...(run.live &&
    run.status === JobStatus.RUNNING &&
    run.openStartUs !== null &&
    run.openServingSide
      ? [{ programId: run.dvrProgramId, startUs: run.openStartUs, side: run.openServingSide }]
      : []),
  ])
}

/** What the players of each court side wear, averaged per analysis. */
async function loadLooks(database: PrismaClient, runIds: string[]) {
  const looks = new Map<string, { left: number[] | null; right: number[] | null }>()
  if (!runIds.length) return looks
  const rows = await database.$queryRaw<Array<{ run: string; side: string; look: string }>>`
    SELECT evidence."analysisRunId"::text AS run, tracklet."courtSide"::text AS side,
           avg(embedding.embedding)::text AS look
    FROM "ReidEvidenceSet" evidence
    JOIN "ReidTracklet" tracklet ON tracklet."evidenceSetId" = evidence.id
    JOIN "ReidFeatureVector" feature ON feature."trackletId" = tracklet.id
    JOIN "ReidSearchEmbedding" embedding ON embedding."featureVectorId" = feature.id
    WHERE evidence."analysisRunId" IN (${Prisma.join(runIds.map(id => Prisma.sql`${id}::uuid`))})
      AND evidence.status = 'READY' AND evidence."supersededAt" IS NULL
      AND embedding."modelNamespace" = ${LOOK_MODEL}
      AND tracklet."courtSide" IN ('LEFT', 'RIGHT')
      AND tracklet."lastFrameIndex" - tracklet."firstFrameIndex" > ${MINIMUM_LOOK_FRAMES}
    GROUP BY 1, 2
    HAVING count(*) >= ${MINIMUM_LOOK_PLAYERS}`
  for (const row of rows) {
    const look = looks.get(row.run) ?? { left: null, right: null }
    look[row.side === 'LEFT' ? 'left' : 'right'] = JSON.parse(row.look) as number[]
    looks.set(row.run, look)
  }
  return looks
}

function humanSide(rally: LoadedRally, projection: CanonicalMatchProjection): Side | null {
  const { autoScoringBasis, autoScoringCourtSide } = rally.activeSubmission!
  if (autoScoringBasis === POINT_BY_HAND) return autoScoringCourtSide
  const resolved =
    (rally.scoreResolutionState ?? rally.activeSubmission!.scoreResolutionState) === 'RESOLVED'
  const side = projection.segmentById.get(rally.id)?.scoringCourtSide
  return resolved && side ? (side === 'left' ? 'LEFT' : 'RIGHT') : null
}

/** A person pressed "?" on purpose, for example for a replayed point. */
function saidUnknown(rally: LoadedRally) {
  const { autoScoringBasis, autoScoringCourtSide } = rally.activeSubmission!
  if (autoScoringBasis === POINT_BY_HAND) return autoScoringCourtSide === null
  return (
    rally.scoreResolutionState === 'UNKNOWN' && lastChosenOutcome(rally.operations) === 'unknown'
  )
}

export const HUMAN_RESULT = {
  id: true,
  scoreResolutionState: true,
  scoringTeamId: true,
  activeSubmission: {
    select: { id: true, autoScoringBasis: true, autoScoringCourtSide: true },
  },
} satisfies Prisma.RallySelect
/** A point given by hand in an automatic match is stored by side, so it counts here as well. */
export const humanResults = (
  rallies: readonly Prisma.RallyGetPayload<{ select: typeof HUMAN_RESULT }>[],
) =>
  rallies
    .flatMap(({ id, scoreResolutionState, scoringTeamId, activeSubmission: submission }) =>
      scoreResolutionState === 'RESOLVED'
        ? [`${id}:${scoringTeamId}`]
        : isDecidedByHand(submission?.autoScoringBasis)
          ? [`${id}:${submission!.id}:${submission!.autoScoringCourtSide}`]
          : [],
    )
    .toSorted()
    .join()

/** Set ends and side changes belong to automation until a person places or removes one. */
async function layoutIsAutomatic(
  database: PrismaClient | Prisma.TransactionClient,
  matchId: string,
) {
  const [match, markers, sets] = await Promise.all([
    database.match.findUnique({ where: { id: matchId }, select: { layoutByHumanAt: true } }),
    database.courtSideSwapMarker.count({ where: { matchId, automatic: false } }),
    database.matchSet.count({
      where: { matchId, winnerAutomatic: false, winningTeamId: { not: null } },
    }),
  ])
  return match !== null && match.layoutByHumanAt === null && markers === 0 && sets === 0
}

export interface LayoutChange {
  rallyId: string
  leftTeamId: string
  rightTeamId: string
  /** False when a set begins and the teams stay where they are. */
  sidesChanged: boolean
  /** The set that ends right before this rally, once its winner is known. */
  ended: { setNumber: number; winningRallyId: string; winningTeamId: string } | null
}

/**
 * Makes the stored automatic set ends and side changes equal to `wanted`. They are replaced as a
 * whole: analyses finish in any order, so an earlier guess may lie at the wrong rally.
 */
export async function writeLayout(
  database: PrismaClient,
  matchId: string,
  wanted: LayoutChange[],
  /** The human results `wanted` was made with; newer ones stop the write. */
  knownResults?: string,
) {
  return database.$transaction(async tx => {
    await tx.$queryRaw<Array<{ locked: string }>>`
      SELECT pg_advisory_xact_lock(hashtextextended(${`match-set:${matchId}`}, 0))::text AS locked
    `
    // Submitting a rally takes this lock too, so no result can slip in between.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${matchId}))`
    if (!(await layoutIsAutomatic(tx, matchId))) return false
    if (knownResults !== undefined) {
      const results = await tx.rally.findMany({
        where: { matchId, activeSubmissionId: { not: null }, voidedAt: null },
        select: HUMAN_RESULT,
      })
      if (humanResults(results) !== knownResults) return false
    }
    const [markers, sets] = await Promise.all([
      tx.courtSideSwapMarker.findMany({ where: { matchId } }),
      tx.matchSet.findMany({ where: { matchId }, orderBy: { setNumber: 'asc' } }),
    ])
    const ends = wanted.flatMap(change => change.ended ?? [])
    const changes = wanted.filter(change => change.sidesChanged)
    const text = (rows: string[]) => rows.toSorted().join()
    const markersMatch =
      text(markers.map(row => `${row.effectiveRallyId}:${row.leftTeamId}`)) ===
      text(changes.map(row => `${row.rallyId}:${row.leftTeamId}`))
    const endsMatch =
      text(
        sets.flatMap(set =>
          set.winningTeamId ? [`${set.winningRallyId}:${set.winningTeamId}`] : [],
        ),
      ) === text(ends.map(end => `${end.winningRallyId}:${end.winningTeamId}`))
    if (markersMatch && endsMatch) return false
    if (!markersMatch) {
      const owner = await tx.matchMember.findFirst({
        where: { matchId },
        orderBy: [{ role: 'asc' }, { userId: 'asc' }],
        select: { userId: true },
      })
      if (!owner) return false
      await tx.courtSideSwapMarker.deleteMany({ where: { matchId, automatic: true } })
      await tx.courtSideSwapMarker.createMany({
        data: changes.map(change => ({
          matchId,
          effectiveRallyId: change.rallyId,
          leftTeamId: change.leftTeamId,
          rightTeamId: change.rightTeamId,
          createdByUserId: owner.userId,
          automatic: true,
        })),
      })
    }
    if (!endsMatch) {
      const now = new Date()
      await tx.matchSet.updateMany({
        where: { matchId, winnerAutomatic: true },
        data: {
          status: 'LIVE',
          endedAt: null,
          winnerAutomatic: false,
          winningRallyId: null,
          winningTeamId: null,
        },
      })
      // A scanned match has all its rallies on one row, while a row holds one winner: every set end
      // goes to the row of its own number, and one open row stays behind them for later rallies.
      const rows = new Map(sets.map(set => [set.setNumber, set.id]))
      const first = wanted[0]
      const lastNumber = ends.reduce((highest, end) => Math.max(highest, end.setNumber), 0)
      for (let setNumber = 1; first && setNumber <= lastNumber + 1; setNumber += 1)
        if (!rows.has(setNumber)) {
          const row = await tx.matchSet.create({
            data: {
              matchId,
              setNumber,
              status: 'LIVE',
              startedAt: now,
              sideAssignments: {
                create: {
                  effectiveFromRallyOrdinal: 1,
                  leftTeamId: first.leftTeamId,
                  rightTeamId: first.rightTeamId,
                },
              },
            },
          })
          rows.set(setNumber, row.id)
        }
      for (const end of ends)
        await tx.matchSet.update({
          where: { id: rows.get(end.setNumber)! },
          data: {
            status: 'FINISHED',
            endedAt: now,
            winnerAutomatic: true,
            winningRallyId: end.winningRallyId,
            winningTeamId: end.winningTeamId,
          },
        })
    }
    return true
  })
}

function namedSetWinner(
  rally: ReturnType<CanonicalMatchProjection['segmentById']['get']>,
): Side | null {
  if (!rally?.winningTeamId) return null
  return rally.winningTeamId === rally.leftTeamId
    ? 'LEFT'
    : rally.winningTeamId === rally.rightTeamId
      ? 'RIGHT'
      : null
}

const withOwnReason = (result: Outcome | undefined) =>
  result ? { side: result.side, basis: withMissed(result.basis, result.missed) } : null

/** What analyses already read have shown; they never change. */
export type RallySignsMemory = Map<string, RallySigns | null>

/**
 * Fills every result a person left open. `complete` is false when something could not be read and
 * the match should be looked at again.
 */
export async function automateMatch(
  deps: MatchAutomationDependencies,
  matchId: string,
  memory: RallySignsMemory = new Map(),
): Promise<{ changed: boolean; complete: boolean }> {
  const { database } = deps
  const [loaded, projection] = await Promise.all([
    loadRallies(database, matchId),
    loadCanonicalMatchProjection(database, matchId),
  ])
  const byId = new Map(loaded.map(rally => [rally.id, rally]))
  const rallies = projection.orderedSegmentIds.flatMap(id => byId.get(id) ?? [])
  const human = new Map(rallies.map(rally => [rally.id, humanSide(rally, projection)]))
  const noPoint = new Set(rallies.filter(saidUnknown).map(rally => rally.id))
  if (rallies.every(rally => human.get(rally.id) !== null || noPoint.has(rally.id)))
    return { changed: false, complete: true }

  const analyses = new Map(
    rallies.map(rally => [rally.id, analysisOf(rally.activeSubmission!)] as const),
  )
  const projected = (rally: LoadedRally) => projection.segmentById.get(rally.id)
  const stored = rallies.map((rally, index) => {
    const before = index > 0 ? projected(rallies[index - 1]!) : undefined
    const now = projected(rally)
    return {
      id: rally.id,
      setNumber: now?.setNumber ?? 1,
      sidesChanged: Boolean(before && now && before.leftTeamId !== now.leftTeamId),
      startsSet: Boolean(before && now && before.setNumber !== now.setNumber),
    }
  })
  let layout = stored
  /** Rallies whose teams stand elsewhere than recorded: no point is better than a wrong one. */
  const doubtful = new Set<string>()
  let automatic = await layoutIsAutomatic(database, matchId)
  let changes = new Set<string>()
  if (automatic) {
    const looks = await loadLooks(
      database,
      [...analyses.values()].flatMap(run => (run ? [run.id] : [])),
    )
    changes = new Set(
      detectSideChanges(
        rallies.map((rally): TeamLook => {
          const look = looks.get(analyses.get(rally.id)?.id ?? '')
          return { id: rally.id, left: look?.left ?? null, right: look?.right ?? null }
        }),
      ),
    )
    const wanted = layoutFromChanges(rallies, changes)
    // Moving a side change would give points a person already awarded to the other team. That match
    // then needs the person's side change; until then nothing is claimed where the two disagree.
    const first = wanted.findIndex(
      (item, index) => item.sidesChanged !== stored[index]!.sidesChanged,
    )
    automatic = first < 0 || rallies.slice(first).every(rally => human.get(rally.id) === null)
    if (automatic) layout = wanted
    else {
      let disagree = false
      for (const [index, item] of wanted.entries()) {
        if (item.sidesChanged !== stored[index]!.sidesChanged) disagree = !disagree
        if (disagree) doubtful.add(item.id)
      }
    }
  }

  const touched = new Map(
    [...analyses].flatMap(([id, run]) => (run ? [[id, reviewedTouches(run)] as const] : [])),
  )
  const outcomeRallies = rallies.map((rally, index): OutcomeRally => {
    const times = rally.activeSubmission!.boundaries.map(boundary => boundary.captureTimeUs)
    const first = touched.get(rally.id)?.first
    return {
      id: rally.id,
      programId: rally.dvrProgramId,
      setNumber: layout[index]!.setNumber,
      startUs: times.length ? times.reduce((a, b) => (a < b ? a : b)) : 0n,
      endUs: times.length ? times.reduce((a, b) => (a > b ? a : b)) : 0n,
      human: human.get(rally.id) ?? null,
      noPoint: noPoint.has(rally.id) || doubtful.has(rally.id),
      setWinner: automatic ? null : namedSetWinner(projected(rally)),
      firstContact: first
        ? {
            courtX: first.courtX,
            isServe:
              // Without a place on the court it is a throw as well as a serve.
              (first.isServe && (first.kind !== null || first.courtX !== null)) ||
              (first.kind === null && rally.activeSubmission!.ballEvents[0]?.kind === 'SERVE'),
            isReception: first.isReception,
          }
        : null,
      sidesChanged: layout[index]!.sidesChanged,
      signs: null,
      waiting: !analyses.get(rally.id) && !NO_ANALYSIS_COMES.has(rally.processingStatus),
    }
  })
  const ended = ['FINISHED', 'FAILED'].includes(rallies.at(-1)!.program.captureSession.status)
  const isOpen = (rally: OutcomeRally | undefined) =>
    rally !== undefined && rally.human === null && !rally.noPoint
  const unread = new Set<string>()
  for (const [index, rally] of outcomeRallies.entries()) {
    // A rally tells its own result by how it ends and the one before by how it begins.
    if (!isOpen(rally) && !isOpen(outcomeRallies[index - 1])) continue
    const analysis = analyses.get(rally.id)
    const asset = analysis?.rawAnalysisDataAsset
    if (!asset || Number(asset.byteLength ?? 0) > MAXIMUM_ANALYSIS_BYTES) continue
    const rate = analysis.analysisDataManifest ?? rallies[index]!.program
    const key = analysis.id
    if (!memory.has(key))
      try {
        memory.set(
          key,
          readRallySigns(await deps.readAnalysisDomain(asset), rate.fpsNum / rate.fpsDen),
        )
      } catch (error) {
        unread.add(rally.id)
        if (index > 0) unread.add(outcomeRallies[index - 1]!.id)
        deps.onError(error, matchId)
      }
    rally.signs = memory.get(key) ?? null
  }
  const serves = await loadSeenServes(database, matchId)
  const notPlayed = piecesNotPlayed(
    outcomeRallies.map((rally, index) => {
      const touches = touched.get(rally.id)?.count
      return {
        id: rally.id,
        startUs: rally.startUs,
        endUs: rally.endUs,
        startsSet: layout[index]!.startsSet,
        ...(touches === undefined ? {} : { touches }),
        // What a person decided is a rally, whatever the analysis saw.
        touched:
          !isOpen(rally) || touches === undefined || unread.has(rally.id)
            ? null
            : // Where somebody was seen to serve, a rally was played, however few touches were found.
              seenServe(rally, serves) !== undefined ||
              wasPlayed(rally.signs, touches, rally.firstContact?.isServe ?? false),
      }
    }),
  )
  for (const rally of outcomeRallies) if (!isOpen(rally)) notPlayed.delete(rally.id)
  for (const rally of rallies)
    if (rally.activeSubmission!.autoScoringBasis === NOT_PLAYED_BY_HAND) notPlayed.add(rally.id)
  if (automatic) {
    const starts = new Set(setsWithoutChange(playedRallies(outcomeRallies, notPlayed)))
    layout = layoutFromChanges(rallies, changes, starts)
    outcomeRallies.forEach((rally, index) => (rally.setNumber = layout[index]!.setNumber))
  }
  const played = playedRallies(outcomeRallies, notPlayed)
  const results = inferOutcomes(withSeenServes(played, serves, ended), ended)

  let changed = false
  for (const rally of rallies) {
    const submission = rally.activeSubmission!
    if (isDecidedByHand(submission.autoScoringBasis)) continue
    const result = notPlayed.has(rally.id)
      ? { side: null, basis: NOT_PLAYED }
      : withOwnReason(results.get(rally.id))
    // What could not be read this time, or waits for a new analysis, must not erase what was known.
    if (!result && (unread.has(rally.id) || !analyses.get(rally.id))) continue
    if (
      submission.autoScoringCourtSide === (result?.side ?? null) &&
      submission.autoScoringBasis === (result?.basis ?? null)
    )
      continue
    await database.$transaction([
      // Somebody may have given the point by hand in the meantime.
      database.rallySubmission.updateMany({
        where: {
          id: submission.id,
          OR: [
            { autoScoringBasis: null },
            { autoScoringBasis: { notIn: [POINT_BY_HAND, NOT_PLAYED_BY_HAND] } },
          ],
        },
        data: {
          autoScoringCourtSide: result?.side ?? null,
          autoScoringBasis: result?.basis ?? null,
        },
      }),
      // Coach pages follow the rally row.
      database.rally.update({ where: { id: rally.id }, data: { updatedAt: new Date() } }),
    ])
    changed = true
  }

  const start = projected(rallies[0]!)
  if (automatic && start?.leftTeamId && start.rightTeamId) {
    let left = start.leftTeamId
    let right = start.rightTeamId
    const wanted = layout.flatMap((item, index): LayoutChange[] => {
      if (!item.sidesChanged && !item.startsSet) return []
      const side = item.startsSet ? setWinnerSide(outcomeRallies, results, index - 1) : null
      const end = side
        ? {
            setNumber: layout[index - 1]!.setNumber,
            winningRallyId: rallies[index - 1]!.id,
            winningTeamId: side === 'LEFT' ? left : right,
          }
        : null
      if (item.sidesChanged) [left, right] = [right, left]
      return [
        {
          rallyId: item.id,
          leftTeamId: left,
          rightTeamId: right,
          sidesChanged: item.sidesChanged,
          ended: end,
        },
      ]
    })
    if (await writeLayout(database, matchId, wanted, humanResults(rallies))) changed = true
  }
  return { changed, complete: unread.size === 0 }
}

const READY: AnnotationStatus = 'READY'

/** Rallies that the automation marked and nobody has submitted or touched since. */
async function openDrafts(database: PrismaClient) {
  const drafts = await database.rally.findMany({
    where: {
      annotationStatus: READY,
      activeSubmissionId: null,
      voidedAt: null,
      // Any later revision means a person is working on this rally.
      annotationRevision: 2n,
      match: { deletionRequestedAt: null },
    },
    select: { id: true },
  })
  return drafts.map(rally => rally.id)
}

async function loadAutomaticScans(database: PrismaClient) {
  const drafts = await openDrafts(database)
  /** Of a match that is done nothing is left to do, however many rallies were found in it. */
  const open: Prisma.RallyProposalWhereInput = {
    OR: [
      { status: RallyProposalStatus.PENDING },
      { status: RallyProposalStatus.ACCEPTED, acceptedRallyId: { in: drafts } },
    ],
  }
  return database.rallyScanRun.findMany({
    where: {
      automaticDeviceSessionId: { not: null },
      status: { not: JobStatus.CANCELLED },
      match: { deletionRequestedAt: null },
      OR: [{ live: false }, { dvrProgram: { captureSession: { autoScan: true } } }],
      proposals: { some: open },
      createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
    },
    select: {
      id: true,
      live: true,
      matchId: true,
      requestedByUserId: true,
      automaticDeviceSessionId: true,
      automaticRole: true,
      dvrProgram: { select: { captureSessionId: true } },
      proposals: {
        where: { status: RallyProposalStatus.PENDING },
        orderBy: { startUs: 'asc' },
        select: { id: true },
      },
    },
  })
}

/** A reason that does not go away by itself, told to the person who started the scan. */
class AutomaticScanStopped extends Error {}
const isPermanent = (error: unknown) =>
  error instanceof AutomaticScanStopped ||
  (error instanceof GraphQLError &&
    ['NOT_FOUND', 'FORBIDDEN'].includes(String(error.extensions.code)))

interface ScanMemory {
  refused: Set<string>
  tries: Map<string, number>
  retryAt: Map<string, number>
}
export const newScanMemory = (): ScanMemory => ({
  refused: new Set(),
  tries: new Map(),
  retryAt: new Map(),
})

/** Marks and submits what a fully automatic scan found, as the person who started it. */
export async function advanceAutomaticScans(
  deps: MatchAutomationDependencies,
  memory: ScanMemory = newScanMemory(),
): Promise<boolean> {
  const { database } = deps
  const runs = await loadAutomaticScans(database)
  let worked = false
  for (const run of runs) {
    if ((memory.retryAt.get(run.id) ?? 0) > Date.now()) continue
    try {
      if (await advanceScan(deps, run, memory)) {
        worked = true
        deps.publish(run.matchId)
      }
    } catch (error) {
      deps.onError(error, run.matchId)
      // A follower gets another editor's session by itself.
      if (run.live || !isPermanent(error)) {
        memory.retryAt.set(run.id, Date.now() + RETRY_MS)
        continue
      }
      // The proposals stay, so a person can go on by hand.
      await database.rallyScanRun.update({
        where: { id: run.id },
        data: {
          automaticDeviceSessionId: null,
          errorMessage:
            `自動處理已停止：${error instanceof Error ? error.message : '原因不明'}`.slice(
              0,
              1_000,
            ),
        },
      })
    }
  }
  return worked
}

async function advanceScan(
  deps: MatchAutomationDependencies,
  run: Awaited<ReturnType<typeof loadAutomaticScans>>[number],
  memory: ScanMemory,
): Promise<boolean> {
  const { database } = deps
  const { refused } = memory
  const pending = run.proposals
    .filter(proposal => !refused.has(proposal.id))
    .slice(0, ACCEPT_BATCH)
    .map(proposal => proposal.id)
  const drafts = async () => {
    const accepted = await database.rallyProposal.findMany({
      where: {
        scanRunId: run.id,
        status: RallyProposalStatus.ACCEPTED,
        acceptedRallyId: { in: await openDrafts(database) },
      },
      orderBy: { startUs: 'asc' },
      select: { id: true, acceptedRallyId: true },
    })
    return accepted.filter(proposal => !refused.has(proposal.id))
  }
  if (!pending.length && !(await drafts()).length) return false

  const identity = {
    userId: run.requestedByUserId,
    role: run.automaticRole ?? UserRole.ANNOTATOR,
    deviceSessionId: run.automaticDeviceSessionId!,
  }
  const session = await database.deviceSession.findFirst({
    where: { id: identity.deviceSessionId, userId: identity.userId, revokedAt: null },
    select: { id: true },
  })
  if (!session) throw new AutomaticScanStopped('啟動它的人已登出，請重新登入後再按一次「全自動」')
  let worked = false
  if (pending.length)
    for (const decision of await acceptRallyProposals(database, deps, identity, pending)) {
      if (decision.accepted) {
        worked = true
        continue
      }
      const tries = (memory.tries.get(decision.proposal_id) ?? 0) + 1
      memory.tries.set(decision.proposal_id, tries)
      // Mostly rallies somebody marked by hand meanwhile. They stay listed for a person to decide.
      if (!decision.retryable || tries >= ACCEPT_TRIES) refused.add(decision.proposal_id)
      else memory.retryAt.set(run.id, Date.now() + RETRY_MS)
      deps.onError(new Error(decision.message ?? 'rally proposal was refused'), run.matchId)
    }
  for (const proposal of await drafts()) {
    const response = await deps.annotation.apply(
      {
        schema_version: '2.0.0',
        command_id: proposalUuid(proposal.id, 'submit'),
        room_id: `match:${run.matchId}:capture:${run.dvrProgram.captureSessionId}`,
        base_revision: '2',
        rally_id: proposal.acceptedRallyId!,
        kind: 'SUBMIT_RALLY',
        payload: {},
      },
      identity,
    )
    if (response.type === 'command_ack') worked = true
    else {
      refused.add(proposal.id)
      deps.onError(new Error(response.message ?? response.code), run.matchId)
    }
  }
  return worked
}

/**
 * One line per match with undecided rallies, made of everything the results depend on. An unchanged
 * line means there is nothing to do, whoever or whatever changed the match before.
 */
async function openMatches(database: PrismaClient) {
  return database.$queryRaw<Array<{ matchId: string; signature: string }>>`
    WITH open AS (
      SELECT DISTINCT rally."matchId" AS id FROM "Rally" rally
      JOIN "Match" match ON match.id = rally."matchId" AND match."deletionRequestedAt" IS NULL
      WHERE rally."activeSubmissionId" IS NOT NULL AND rally."voidedAt" IS NULL
        AND rally."scoreResolutionState" <> 'RESOLVED'
    )
    SELECT open.id::text AS "matchId", concat_ws('|',
      (SELECT "layoutByHumanAt" FROM "Match" WHERE id = open.id),
      (SELECT md5(string_agg(concat_ws(':', rally.id, rally."activeSubmissionId",
          rally."scoreResolutionState", rally."scoringCourtSide", rally."scoringTeamId", run.id, run."reviewRevision",
          (SELECT string_agg(concat(kind."contactId", kind.kind), ',' ORDER BY kind."contactId")
            FROM "AnalysisHitKind" kind WHERE kind."analysisRunId" = run.id),
          evidence.id, capture.status,
          rally."processingStatus" IN ('FAILED', 'CANCELLED'),
          CASE WHEN submission."autoScoringBasis" IN ('manual', 'not_play_manual')
            THEN concat(submission."autoScoringBasis", submission."autoScoringCourtSide") END), ',' ORDER BY rally.id, run.id, evidence.id))
        FROM "Rally" rally
        JOIN "RallySubmission" submission ON submission.id = rally."activeSubmissionId"
        JOIN "DvrProgram" program ON program.id = rally."dvrProgramId"
        JOIN "CaptureSession" capture ON capture.id = program."captureSessionId"
        LEFT JOIN "AnalysisRun" run
          ON run."submissionId" = rally."activeSubmissionId" AND run.status = 'COMPLETED'
        LEFT JOIN "ReidEvidenceSet" evidence
          ON evidence."analysisRunId" = run.id AND evidence.status = 'READY'
        WHERE rally."matchId" = open.id AND rally."voidedAt" IS NULL
          AND rally."activeSubmissionId" IS NOT NULL),
      (SELECT string_agg(concat_ws(':', "openStartUs", "openServingSide"), ',' ORDER BY id)
        FROM "RallyScanRun" WHERE "matchId" = open.id AND live),
      (SELECT string_agg(concat_ws(':', id, "winningRallyId", "winningTeamId"), ',' ORDER BY id)
        FROM "MatchSet" WHERE "matchId" = open.id AND "winningTeamId" IS NOT NULL),
      (SELECT string_agg(concat_ws(':', "effectiveRallyId", "leftTeamId"), ',' ORDER BY id)
        FROM "CourtSideSwapMarker" WHERE "matchId" = open.id)) AS signature
    FROM open`
}

export function createMatchAutomation(
  deps: MatchAutomationDependencies,
  intervalMs = MATCH_AUTOMATION_INTERVAL_MS,
) {
  const seen = new Map<string, string>()
  const retryAt = new Map<string, number>()
  const signs: RallySignsMemory = new Map()
  const scans = newScanMemory()
  const names = newJerseyNameMemory()
  /** Finds rallies in what just arrived and has them cut. Nothing slower may hold this up. */
  async function follow() {
    try {
      for (const matchId of await followCaptures(deps.database, deps.onError)) deps.publish(matchId)
    } catch (error) {
      deps.onError(error, null)
    }
    try {
      await advanceAutomaticScans(deps, scans)
    } catch (error) {
      deps.onError(error, null)
    }
  }

  /** Names, points and sides, once there are analyses. */
  async function judge() {
    try {
      for (const matchId of await findHallCourts(deps)) deps.publish(matchId)
    } catch (error) {
      deps.onError(error, null)
    }
    try {
      for (const matchId of await nameByNumbers(deps, names)) deps.publish(matchId)
    } catch (error) {
      deps.onError(error, null)
    }
    for (const { matchId, signature } of await openMatches(deps.database)) {
      if (seen.get(matchId) === signature || (retryAt.get(matchId) ?? 0) > Date.now()) continue
      let complete = false
      try {
        const outcome = await automateMatch(deps, matchId, signs)
        complete = outcome.complete
        if (outcome.changed) deps.publish(matchId)
      } catch (error) {
        deps.onError(error, matchId)
      }
      // The line from before the work: whatever arrived meanwhile makes the next one differ.
      if (complete) seen.set(matchId, signature)
      else retryAt.set(matchId, Date.now() + RETRY_MS)
    }
  }

  const loops = [
    { work: follow, pauseMs: Math.min(FOLLOW_INTERVAL_MS, intervalMs) },
    { work: judge, pauseMs: intervalMs },
  ].map(({ work, pauseMs }) => {
    let stopped = true
    let timer: ReturnType<typeof setTimeout> | null = null
    let running: Promise<void> = Promise.resolve()
    const schedule = (delay: number) => {
      if (stopped) return
      timer = setTimeout(() => {
        running = work()
          .catch(error => deps.onError(error, null))
          .finally(() => schedule(pauseMs))
      }, delay)
    }
    return {
      start() {
        if (!stopped) return
        stopped = false
        schedule(0)
      },
      async stop() {
        stopped = true
        if (timer) clearTimeout(timer)
        await running
      },
    }
  })

  return {
    start: () => loops.forEach(loop => loop.start()),
    async stop() {
      await Promise.all(loops.map(loop => loop.stop()))
    },
    async tick() {
      await follow()
      await judge()
    },
  }
}
