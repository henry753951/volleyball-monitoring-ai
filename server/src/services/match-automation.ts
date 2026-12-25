import type { PrismaClient } from '@volleyball-monitoring/db'
import {
  JobStatus,
  Prisma,
  RallyProposalStatus,
  UserRole,
  type AnnotationStatus,
} from '@volleyball-monitoring/db/client'
import {
  celebratingSide,
  detectSideChanges,
  inferOutcomes,
  type OutcomeRally,
  type Side,
  type TeamLook,
} from '../domain/rally-outcome.js'
import {
  loadCanonicalMatchProjection,
  type CanonicalMatchProjection,
} from './canonical-match-projection.js'
import {
  acceptRallyProposals,
  proposalUuid,
  type AcceptRallyProposalDependencies,
} from './rally-scan.js'

export const MATCH_AUTOMATION_INTERVAL_MS = 2_000
const LOOK_BACK_MS = 120_000
/** Short tracks are often passers-by and say little about a team's shirt. */
const MINIMUM_LOOK_FRAMES = 60
const MINIMUM_LOOK_PLAYERS = 3
const LOOK_MODEL = 'sports-osnet/x1/v1'
const MAXIMUM_SETS = 5
const ACCEPT_BATCH = 20
const MAXIMUM_ANALYSIS_BYTES = 128 * 1024 * 1024

export interface MatchAutomationDependencies extends AcceptRallyProposalDependencies {
  database: PrismaClient
  /** The provider's own JSON of one analysis; only read when nothing better is known. */
  readAnalysisDomain(asset: { bucket: string; objectKey: string }): Promise<unknown>
  publish(matchId: string): void
  onError(error: unknown, matchId: string | null): void
}

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

function loadRallies(database: PrismaClient, matchId: string) {
  return database.rally.findMany({
    where: { matchId, activeSubmissionId: { not: null }, voidedAt: null },
    select: {
      id: true,
      dvrProgramId: true,
      scoreResolutionState: true,
      program: { select: { captureSession: { select: { status: true } } } },
      activeSubmission: {
        select: {
          id: true,
          scoreResolutionState: true,
          autoScoringCourtSide: true,
          autoScoringBasis: true,
          autoSideChangeAt: true,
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
  contactEvents: {
    orderBy: { sequenceIndex: 'asc' },
    take: 1,
    select: {
      actors: {
        orderBy: { associationConfidence: { sort: 'desc', nulls: 'last' } },
        take: 1,
        select: { courtX: true, action: true },
      },
    },
  },
} satisfies Prisma.AnalysisRunSelect

type LoadedRally = Awaited<ReturnType<typeof loadRallies>>[number]
type Submission = NonNullable<LoadedRally['activeSubmission']>
const analysisOf = (submission: Submission) =>
  submission.analysisRuns[0] ?? submission.analysisSourceRun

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
  const resolved =
    (rally.scoreResolutionState ?? rally.activeSubmission!.scoreResolutionState) === 'RESOLVED'
  const side = projection.segmentById.get(rally.id)?.scoringCourtSide
  return resolved && side ? (side === 'left' ? 'LEFT' : 'RIGHT') : null
}

/** A match in which a person already placed set ends or side changes keeps them all to itself. */
async function layoutIsAutomatic(database: PrismaClient, matchId: string) {
  const [markers, sets] = await Promise.all([
    database.courtSideSwapMarker.count({ where: { matchId, automatic: false } }),
    database.matchSet.count({
      where: { matchId, winnerAutomatic: false, winningTeamId: { not: null } },
    }),
  ])
  return markers === 0 && sets === 0
}

/**
 * Records a set end. A scanned match has all its rallies on one set row, while a row holds one
 * winner, so the result goes to the row of that set number and later rows are made when missing.
 */
async function endSet(
  database: PrismaClient,
  input: {
    matchId: string
    setNumber: number
    winningRallyId: string
    winningTeamId: string
    leftTeamId: string
    rightTeamId: string
  },
) {
  await database.$transaction(async tx => {
    await tx.$queryRaw<Array<{ locked: string }>>`
      SELECT pg_advisory_xact_lock(hashtextextended(${`match-set:${input.matchId}`}, 0))::text AS locked
    `
    const sets = await tx.matchSet.findMany({
      where: { matchId: input.matchId },
      orderBy: { setNumber: 'asc' },
    })
    const now = new Date()
    const highest = sets.at(-1)?.setNumber ?? 0
    const openRow = (setNumber: number) =>
      tx.matchSet.create({
        data: {
          matchId: input.matchId,
          setNumber,
          status: 'LIVE',
          startedAt: now,
          sideAssignments: {
            create: {
              effectiveFromRallyOrdinal: 1,
              leftTeamId: input.leftTeamId,
              rightTeamId: input.rightTeamId,
            },
          },
        },
      })
    const free = sets.filter(set => !set.winningTeamId)
    const row =
      free.find(set => set.setNumber === input.setNumber) ?? free[0] ?? (await openRow(highest + 1))
    await tx.matchSet.update({
      where: { id: row.id },
      data: {
        status: 'FINISHED',
        endedAt: now,
        winningTeamId: input.winningTeamId,
        winningRallyId: input.winningRallyId,
        winnerAutomatic: true,
      },
    })
    if (!free.some(set => set.setNumber > row.setNumber))
      await openRow(Math.max(highest, row.setNumber) + 1)
  })
}

/** Adds the missing side change, and the end of the set before it when it was not the fifth. */
async function applySideChange(
  deps: MatchAutomationDependencies,
  input: {
    matchId: string
    userId: string
    rally: LoadedRally
    previousId: string
    projection: CanonicalMatchProjection
  },
) {
  const { database } = deps
  const before = input.projection.segmentById.get(input.previousId)
  if (!before?.leftTeamId || !before.rightTeamId) return
  const { leftTeamId, rightTeamId } = before
  const leader =
    before.officialLeftScoreAfter === before.officialRightScoreAfter
      ? null
      : before.officialLeftScoreAfter > before.officialRightScoreAfter
        ? leftTeamId
        : rightTeamId
  // Whoever wins the last point wins the set, whatever a missed rally did to the count.
  const winner = before.scoringTeamId ?? leader
  if (before.setNumber < MAXIMUM_SETS && winner && !before.endsSet)
    await endSet(database, {
      matchId: input.matchId,
      setNumber: before.setNumber,
      winningRallyId: input.previousId,
      winningTeamId: winner,
      leftTeamId,
      rightTeamId,
    })
  await database.$transaction([
    database.courtSideSwapMarker.createMany({
      data: {
        matchId: input.matchId,
        effectiveRallyId: input.rally.id,
        leftTeamId: rightTeamId,
        rightTeamId: leftTeamId,
        createdByUserId: input.userId,
        automatic: true,
      },
      skipDuplicates: true,
    }),
    // Deleting the marker by hand is final: this rally is never changed again.
    database.rallySubmission.update({
      where: { id: input.rally.activeSubmission!.id },
      data: { autoSideChangeAt: new Date() },
    }),
  ])
}

/** Fills every result a person left open. Returns true when something visible changed. */
export async function automateMatch(
  deps: MatchAutomationDependencies,
  matchId: string,
): Promise<boolean> {
  const { database } = deps
  let changed = false
  // Every pass adds at most one side change, so later results are counted for the right team.
  for (let pass = 0; pass < 8; pass += 1) {
    const [loaded, projection] = await Promise.all([
      loadRallies(database, matchId),
      loadCanonicalMatchProjection(database, matchId),
    ])
    const byId = new Map(loaded.map(rally => [rally.id, rally]))
    const rallies = projection.orderedSegmentIds.flatMap(id => byId.get(id) ?? [])
    if (!rallies.some(rally => humanSide(rally, projection) === null)) return changed

    const analyses = new Map(
      rallies.map(rally => [rally.id, analysisOf(rally.activeSubmission!)] as const),
    )
    const changes = new Set<string>()
    if (await layoutIsAutomatic(database, matchId)) {
      const looks = await loadLooks(
        database,
        [...analyses.values()].flatMap(run => (run ? [run.id] : [])),
      )
      const teamLooks: TeamLook[] = rallies.map(rally => {
        const look = looks.get(analyses.get(rally.id)?.id ?? '')
        return { id: rally.id, left: look?.left ?? null, right: look?.right ?? null }
      })
      for (const id of detectSideChanges(teamLooks)) changes.add(id)
    }
    const projectedLeft = (index: number) =>
      projection.segmentById.get(rallies[index]!.id)?.leftTeamId ?? null
    const pending = rallies.findIndex(
      (rally, index) =>
        index > 0 &&
        changes.has(rally.id) &&
        rally.activeSubmission!.autoSideChangeAt === null &&
        projectedLeft(index) === projectedLeft(index - 1),
    )

    const outcomeRallies = rallies.map((rally, index): OutcomeRally => {
      const times = rally.activeSubmission!.boundaries.map(boundary => boundary.captureTimeUs)
      const actor = analyses.get(rally.id)?.contactEvents[0]?.actors[0]
      const label = record(actor?.action)?.label
      return {
        id: rally.id,
        programId: rally.dvrProgramId,
        setNumber: projection.segmentById.get(rally.id)?.setNumber ?? 1,
        startUs: times.length ? times.reduce((a, b) => (a < b ? a : b)) : 0n,
        endUs: times.length ? times.reduce((a, b) => (a > b ? a : b)) : 0n,
        human: humanSide(rally, projection),
        firstContact: actor
          ? {
              courtX: actor.courtX,
              isServe:
                label === 'serving' || rally.activeSubmission!.ballEvents[0]?.kind === 'SERVE',
            }
          : null,
        sidesChanged:
          index === pending || (index > 0 && projectedLeft(index) !== projectedLeft(index - 1)),
        teamActivity: null,
      }
    })
    const live = ['LIVE', 'STARTING', 'RECONNECTING'].includes(
      rallies.at(-1)!.program.captureSession.status,
    )
    let results = inferOutcomes(outcomeRallies, !live)
    for (const [index, rally] of outcomeRallies.entries()) {
      if (rally.human !== null || results.has(rally.id)) continue
      if (index === outcomeRallies.length - 1 && live) continue
      const asset = analyses.get(rally.id)?.rawAnalysisDataAsset
      if (!asset || Number(asset.byteLength ?? 0) > MAXIMUM_ANALYSIS_BYTES) continue
      try {
        rally.teamActivity = readTeamActivity(
          await deps.readAnalysisDomain(asset),
          Number(rally.endUs - rally.startUs) / 1_000_000,
        )
      } catch (error) {
        deps.onError(error, matchId)
      }
    }
    results = inferOutcomes(outcomeRallies, !live)

    for (const rally of rallies) {
      const submission = rally.activeSubmission!
      const result = results.get(rally.id) ?? null
      if (
        submission.autoScoringCourtSide === (result?.side ?? null) &&
        submission.autoScoringBasis === (result?.basis ?? null)
      )
        continue
      await database.$transaction([
        database.rallySubmission.update({
          where: { id: submission.id },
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
    if (pending < 1) return changed

    const owner = await database.matchMember.findFirst({
      where: { matchId },
      orderBy: [{ role: 'asc' }, { userId: 'asc' }],
      select: { userId: true },
    })
    if (!owner) return changed
    await applySideChange(deps, {
      matchId,
      userId: owner.userId,
      rally: rallies[pending]!,
      previousId: rallies[pending - 1]!.id,
      projection: await loadCanonicalMatchProjection(database, matchId),
    })
    changed = true
  }
  return changed
}

export function readTeamActivity(domain: unknown, durationS: number): Side | null {
  const extensions = record(record(domain)?.extensions)
  const frames = record(extensions?.group_activity)?.frames
  if (!Array.isArray(frames)) return null
  return celebratingSide(
    frames.flatMap(value => {
      const frame = record(value)
      return frame && typeof frame.label === 'string' && typeof frame.confidence === 'number'
        ? [
            {
              frame_index: String(frame.frame_index),
              label: frame.label,
              confidence: frame.confidence,
            },
          ]
        : []
    }),
    Number(extensions?.canonical_frame_count),
    durationS,
  )
}

const READY: AnnotationStatus = 'READY'

function loadAutomaticScans(database: PrismaClient) {
  return database.rallyScanRun.findMany({
    where: {
      automaticDeviceSessionId: { not: null },
      status: { not: JobStatus.CANCELLED },
      match: { deletionRequestedAt: null },
      proposals: {
        some: { status: { in: [RallyProposalStatus.PENDING, RallyProposalStatus.ACCEPTED] } },
      },
      createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
    },
    select: {
      id: true,
      matchId: true,
      requestedByUserId: true,
      automaticDeviceSessionId: true,
      automaticRole: true,
      dvrProgram: { select: { captureSessionId: true } },
      proposals: {
        where: { status: { in: [RallyProposalStatus.PENDING, RallyProposalStatus.ACCEPTED] } },
        orderBy: { startUs: 'asc' },
        select: { id: true, status: true, acceptedRallyId: true },
      },
    },
  })
}

/** Marks and submits what a fully automatic scan found, as the person who started it. */
export async function advanceAutomaticScans(
  deps: MatchAutomationDependencies,
  refused: Set<string> = new Set(),
): Promise<boolean> {
  const { database } = deps
  const runs = await loadAutomaticScans(database)
  let worked = false
  for (const run of runs) {
    try {
      if (await advanceScan(deps, run, refused)) {
        worked = true
        deps.publish(run.matchId)
      }
    } catch (error) {
      deps.onError(error, run.matchId)
      // For example a signed-out session. The proposals stay, so a person can go on by hand.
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
  refused: Set<string>,
): Promise<boolean> {
  const { database } = deps
  let worked = false
  const identity = {
    userId: run.requestedByUserId,
    role: run.automaticRole ?? UserRole.ANNOTATOR,
    deviceSessionId: run.automaticDeviceSessionId!,
  }
  const session = await database.deviceSession.findFirst({
    where: { id: identity.deviceSessionId, userId: identity.userId, revokedAt: null },
    select: { id: true },
  })
  if (!session) throw new Error('啟動它的人已登出，請重新登入後再按一次「全自動」')
  const pending = run.proposals
    .filter(
      proposal => proposal.status === RallyProposalStatus.PENDING && !refused.has(proposal.id),
    )
    .slice(0, ACCEPT_BATCH)
    .map(proposal => proposal.id)
  if (pending.length) {
    const decisions = await acceptRallyProposals(database, deps, identity, pending)
    // Mostly rallies somebody marked by hand meanwhile. They stay listed for a person to decide.
    for (const decision of decisions) {
      if (decision.accepted) worked = true
      else refused.add(decision.proposal_id)
    }
  }
  const accepted = await database.rallyProposal.findMany({
    where: {
      scanRunId: run.id,
      status: RallyProposalStatus.ACCEPTED,
      acceptedRallyId: { not: null },
    },
    orderBy: { startUs: 'asc' },
    select: { id: true, acceptedRallyId: true },
  })
  const drafts = await database.rally.findMany({
    where: {
      id: { in: accepted.map(proposal => proposal.acceptedRallyId!) },
      annotationStatus: READY,
      activeSubmissionId: null,
      voidedAt: null,
    },
    select: { id: true, annotationRevision: true },
  })
  const draftById = new Map(drafts.map(draft => [draft.id, draft]))
  for (const proposal of accepted) {
    const draft = draftById.get(proposal.acceptedRallyId!)
    // Any later revision means a person is working on this rally.
    if (!draft || draft.annotationRevision !== 2n || refused.has(proposal.id)) continue
    const response = await deps.annotation.apply(
      {
        schema_version: '2.0.0',
        command_id: proposalUuid(proposal.id, 'submit'),
        room_id: `match:${run.matchId}:capture:${run.dvrProgram.captureSessionId}`,
        base_revision: draft.annotationRevision.toString(),
        rally_id: draft.id,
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

/** Matches whose results may be stale: something was submitted, scored or analysed lately. */
async function touchedMatches(database: PrismaClient, since: Date | null) {
  const open = {
    activeSubmissionId: { not: null },
    voidedAt: null,
    scoreResolutionState: { not: 'RESOLVED' as const },
  }
  const rows = await database.rally.findMany({
    where: {
      match: { deletionRequestedAt: null },
      ...(since
        ? {
            OR: [
              { updatedAt: { gte: since } },
              {
                submissions: {
                  some: {
                    analysisRuns: {
                      some: {
                        OR: [
                          { activatedAt: { gte: since } },
                          { reidEvidenceSets: { some: { readyAt: { gte: since } } } },
                        ],
                      },
                    },
                  },
                },
              },
            ],
          }
        : open),
    },
    distinct: ['matchId'],
    select: { matchId: true },
  })
  return rows.map(row => row.matchId)
}

/** What the results depend on, so an unchanged match costs one small query. */
async function signature(database: PrismaClient, matchId: string) {
  const [row] = await database.$queryRaw<Array<{ value: string | null }>>`
    SELECT md5(string_agg(concat_ws(':', rally.id, rally."activeSubmissionId",
      rally."scoreResolutionState", rally."scoringCourtSide", rally."scoringTeamId", run.id,
      evidence.id, marker.id, capture.status), ',' ORDER BY rally.id, run.id, evidence.id)) AS value
    FROM "Rally" rally
    JOIN "DvrProgram" program ON program.id = rally."dvrProgramId"
    JOIN "CaptureSession" capture ON capture.id = program."captureSessionId"
    LEFT JOIN "AnalysisRun" run
      ON run."submissionId" = rally."activeSubmissionId" AND run.status = 'COMPLETED'
    LEFT JOIN "ReidEvidenceSet" evidence
      ON evidence."analysisRunId" = run.id AND evidence.status = 'READY'
    LEFT JOIN "CourtSideSwapMarker" marker ON marker."effectiveRallyId" = rally.id
    WHERE rally."matchId" = ${matchId}::uuid AND rally."voidedAt" IS NULL
      AND rally."activeSubmissionId" IS NOT NULL`
  return row?.value ?? ''
}

export function createMatchAutomation(
  deps: MatchAutomationDependencies,
  intervalMs = MATCH_AUTOMATION_INTERVAL_MS,
) {
  const seen = new Map<string, string>()
  const refused = new Set<string>()
  let first = true
  let stopped = true
  let timer: ReturnType<typeof setTimeout> | null = null
  let running: Promise<void> = Promise.resolve()

  async function tick() {
    try {
      await advanceAutomaticScans(deps, refused)
    } catch (error) {
      deps.onError(error, null)
    }
    const since = first ? null : new Date(Date.now() - LOOK_BACK_MS)
    const matches = await touchedMatches(deps.database, since)
    first = false
    for (const matchId of matches) {
      try {
        const before = await signature(deps.database, matchId)
        if (seen.get(matchId) === before) continue
        if (await automateMatch(deps, matchId)) deps.publish(matchId)
        seen.set(matchId, await signature(deps.database, matchId))
      } catch (error) {
        deps.onError(error, matchId)
      }
    }
  }

  function schedule(delay: number) {
    if (stopped) return
    timer = setTimeout(() => {
      running = tick()
        .catch(error => deps.onError(error, null))
        .finally(() => schedule(intervalMs))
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
    tick,
  }
}
