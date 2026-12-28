import { readHitKinds } from './hit-kinds.js'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { IdentitySource, JobStatus, Prisma, UserRole } from '@volleyball-monitoring/db/client'
import { GraphQLError } from 'graphql'
import {
  projectCanonicalMatch,
  loadCanonicalMatchProjection,
} from './canonical-match-projection.js'

const quality = (entries: Iterable<string>) => {
  const counts: Record<string, number> = {}
  for (const entry of entries) counts[entry] = (counts[entry] ?? 0) + 1
  return counts
}
const metric = (
  value: number,
  sampleCount: number,
  excludedCount: number,
  unknownCount: number,
  qualityBreakdown: Record<string, number>,
  featureDependencies: string[],
) => ({
  value,
  sample_count: sampleCount,
  excluded_count: excludedCount,
  unknown_count: unknownCount,
  quality_breakdown: qualityBreakdown,
  feature_dependencies: featureDependencies,
})

const SYSTEM_TRACK_METADATA_KEY = '__volleyball_system'
const OBSERVED_FRAME_RANGES_KEY = 'observed_frame_ranges_v1'
type ObservedFrameRange = { start: bigint; end: bigint }

function observedFrameRanges(metadata: unknown): ObservedFrameRange[] | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  const system = (metadata as Record<string, unknown>)[SYSTEM_TRACK_METADATA_KEY]
  if (!system || typeof system !== 'object' || Array.isArray(system)) return null
  const raw = (system as Record<string, unknown>)[OBSERVED_FRAME_RANGES_KEY]
  if (!Array.isArray(raw)) return null
  const ranges: ObservedFrameRange[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const start = (item as Record<string, unknown>).start
    const end = (item as Record<string, unknown>).end
    if (
      typeof start !== 'string' ||
      typeof end !== 'string' ||
      !/^\d+$/.test(start) ||
      !/^\d+$/.test(end)
    )
      return null
    const startFrame = BigInt(start)
    const endFrame = BigInt(end)
    if (startFrame > endFrame) return null
    ranges.push({ start: startFrame, end: endFrame })
  }
  return ranges.sort((left, right) =>
    left.start < right.start ? -1 : left.start > right.start ? 1 : 0,
  )
}

export function observedFrameRangesOverlap(leftMetadata: unknown, rightMetadata: unknown) {
  const left = observedFrameRanges(leftMetadata)
  const right = observedFrameRanges(rightMetadata)
  // Missing exact presence is deliberately non-conflicting. A broad
  // first/last interval must never silently unbind another Local ID.
  if (!left || !right) return false
  let rightIndex = 0
  for (const leftRange of left) {
    while (rightIndex < right.length && right[rightIndex]!.end < leftRange.start) rightIndex += 1
    if (rightIndex >= right.length) return false
    if (right[rightIndex]!.start <= leftRange.end) return true
  }
  return false
}

function observedFrameRangesForOutput(metadata: unknown) {
  const ranges = observedFrameRanges(metadata)
  return (
    ranges?.map(range => ({ start: range.start.toString(), end: range.end.toString() })) ?? null
  )
}

export function providerContactSemantic(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const evidence = value as Record<string, unknown>
  const groupLabel =
    typeof evidence.group_activity_label === 'string'
      ? evidence.group_activity_label.toLowerCase()
      : ''
  const groupMatch = groupLabel.match(/^([lr])_(pass|set|spike)$/)
  const phaseValue =
    typeof evidence.phase === 'string' ? evidence.phase.toLowerCase() : groupMatch?.[2]
  const sideValue =
    typeof evidence.court_side === 'string'
      ? evidence.court_side.toLowerCase()
      : groupMatch?.[1] === 'l'
        ? 'left'
        : groupMatch?.[1] === 'r'
          ? 'right'
          : null
  if (
    (phaseValue !== 'pass' && phaseValue !== 'set' && phaseValue !== 'spike') ||
    (sideValue !== 'left' && sideValue !== 'right')
  )
    return null
  return {
    phase: phaseValue,
    courtSide: sideValue,
    actionKey: phaseValue === 'pass' ? 'receive' : phaseValue,
  } as const
}

const HITTER_ACTION_KEYS: Readonly<Record<string, string>> = {
  serving: 'serve',
  digging: 'receive',
  setting: 'set',
  spiking: 'spike',
  blocking: 'block',
}

/** Hit type of a contact nobody labelled, read from what its hitter was doing. */
export function hitterActionKey(action: unknown): string | null {
  const label =
    action && typeof action === 'object' && !Array.isArray(action)
      ? (action as Record<string, unknown>).label
      : action
  return typeof label === 'string' ? (HITTER_ACTION_KEYS[label.toLowerCase()] ?? null) : null
}

/** Players near the net are often tracked without a side; clear of it, their position tells. */
export function sideOfPosition(courtX: number | null | undefined): 'left' | 'right' | null {
  if (courtX === null || courtX === undefined) return null
  return courtX < 0.47 ? 'left' : courtX > 0.53 ? 'right' : null
}

type ScoredHit = {
  action_key: string
  team_id: string | null
  outcome: string
  result_key?: string | null
  roster_entry_id?: string | null
  action_confidence?: number | null
  ball_3d?: { height_m: number | null }
  /** A provider guessed the kind of an unclassified CONTACT. Internal to scoring. */
  inferredContact?: boolean
  /** Microseconds from the start of the clip. */
  anchor_time_us?: string
}

/** A dead ball ends the rally this soon after the last touch; later, touches were not seen. */
const DEAD_BALL_US = 4_500_000

/** The picture ends this soon after a ball that nobody plays on; later there was more to see. */
const OVER_US = 2_500_000

const isOver = (hits: readonly ScoredHit[], rallyEndUs: number | null) =>
  rallyEndUs !== null && rallyEndUs - Number(hits.at(-1)?.anchor_time_us ?? Number.NaN) <= OVER_US

/**
 * By the rules of the game the first touch after a serve or an attack of the others receives it,
 * also with both hands overhead. Only what a model named is put right.
 */
export function nameFirstTouches<T extends ScoredHit>(hits: readonly T[]): T[] {
  return hits.map((hit, index) => {
    const before = hits[index - 1]
    const answers =
      (before?.action_key === 'spike' || before?.action_key === 'serve') &&
      before.team_id !== null &&
      hit.team_id !== null &&
      hit.team_id !== before.team_id
    return answers && hit.inferredContact && hit.action_key === 'set'
      ? { ...hit, action_key: 'receive' }
      : hit
  })
}

/**
 * The last serve or attack of the side that lost, when nothing was made of it afterwards: a ball
 * that goes out or into the net, or comes back from the hands of the others. At most one touch of
 * them may follow, and the rally must be over then, or their own attack was not seen.
 */
function losingHit(hits: readonly ScoredHit[], winnerId: string, rallyEndUs: number | null) {
  const index = hits.findLastIndex(hit => hit.action_key === 'spike' || hit.action_key === 'serve')
  const hit = hits[index]
  if (!hit?.team_id || hit.team_id === winnerId) return -1
  const after = hits.slice(index + 1)
  if (!after.length) return index
  return after.length === 1 &&
    ['receive', 'hit', 'block'].includes(after[0]!.action_key) &&
    isOver(hits, rallyEndUs)
    ? index
    : -1
}

/** A block-out can leave the last point on the attacker's side. Only discount a guessed contact
 * close to the floor (about one ball diameter) with a weak association to a nearby track. */
function isLikelyLanding(end: ScoredHit, attack: ScoredHit) {
  const height = end.ball_3d?.height_m
  const confidence = end.action_confidence
  return (
    end.inferredContact &&
    (end.action_key === 'hit' || end.action_key === 'receive') &&
    end.team_id === attack.team_id &&
    (!end.roster_entry_id || end.roster_entry_id === attack.roster_entry_id) &&
    !end.result_key &&
    end.outcome === 'unknown' &&
    height != null &&
    height >= 0 &&
    height <= 0.25 &&
    confidence != null &&
    confidence >= 0 &&
    confidence < 0.25
  )
}

/**
 * A successful serve may only have started the rally. Credit the last serve or attack of the
 * scoring team only when the recorded results and the following play are consistent with a point.
 */
export function winningHit(
  hits: readonly ScoredHit[],
  winnerId: string | null,
  rallyEndUs: number | null = null,
) {
  if (!winnerId) return -1
  const last = Number(hits.at(-1)?.anchor_time_us ?? Number.NaN)
  if (rallyEndUs !== null && rallyEndUs - last > DEAD_BALL_US) return -1
  // A judged kill can end with a dig and a landing. Predictions for those CONTACTs are weaker
  // evidence than the judgment. Never look past a later typed action, correction or same-team hit.
  const judged = hits.findLastIndex(item => !item.inferredContact)
  const attack = hits[judged]
  if (
    attack?.action_key === 'spike' &&
    attack.result_key === 'success' &&
    attack.outcome !== 'lost' &&
    attack.team_id === winnerId &&
    hits.length - judged <= 3 &&
    hits
      .slice(judged + 1)
      .every(item => item.team_id !== winnerId && !item.result_key && item.outcome === 'unknown')
  )
    return judged
  const index = hits.findLastIndex(hit => hit.action_key === 'spike' || hit.action_key === 'serve')
  const hit = hits[index]
  if (!hit || hit.team_id !== winnerId || hit.result_key === 'failure' || hit.outcome === 'lost')
    return -1
  let after = hits.slice(index + 1)
  const [receive, end] = after
  if (
    hit.action_key === 'spike' &&
    hit.result_key === 'success' &&
    ((after.length === 1 && receive && isLikelyLanding(receive, hit)) ||
      (after.length === 2 &&
        receive?.action_key === 'block' &&
        receive.team_id &&
        receive.team_id !== winnerId &&
        !receive.result_key &&
        receive.outcome === 'unknown' &&
        end &&
        isLikelyLanding(end, hit)))
  )
    return index
  // A failed reception may be followed by an unclassified landing (ADR 0046). The engine can
  // associate it with a nearby track, even on the serving side. Keep any identified player.
  if (
    hit.action_key === 'serve' &&
    after.length === 2 &&
    receive?.action_key === 'receive' &&
    receive.result_key === 'failure' &&
    receive.team_id &&
    receive.team_id !== winnerId &&
    end?.action_key === 'hit' &&
    !end.roster_entry_id &&
    !end.result_key &&
    end.outcome === 'unknown'
  )
    after = [receive]
  // An attack that the others only picked up, or that came back from their block and was over: the
  // same as `lastAttack` of the web app, for touches that nobody but the model named.
  if (
    hit.action_key === 'spike' &&
    hits[index - 1]?.action_key !== 'serve' &&
    after.length <= 2 &&
    after.every(
      item =>
        item.inferredContact &&
        !item.result_key &&
        item.outcome === 'unknown' &&
        item.action_key !== 'set' &&
        !(item.action_key === 'block' && item.team_id === winnerId),
    ) &&
    isOver(hits, rallyEndUs)
  )
    return index
  if (
    after.some(
      item =>
        item.team_id === winnerId ||
        item.action_key === 'set' ||
        item.result_key === 'success' ||
        item.outcome === 'won',
    )
  )
    return -1
  if (after.filter(item => item.action_key !== 'block').length > 1) return -1
  if (hit.action_key === 'serve') {
    if (index !== 0 || after.some(item => item.action_key === 'block')) return -1
  } else if (index > 0 && hits[index - 1]!.action_key === 'serve') return -1
  return index
}

/**
 * Results of hits nobody judged, read from who won the rally. `hits` are the hits of one rally in
 * order. Judged hits are left alone.
 */
export function inferHitOutcomes<T extends ScoredHit>(
  hits: readonly T[],
  winnerId: string | null,
  rallyEndUs: number | null = null,
): T[] {
  if (!winnerId) return [...hits]
  const winning = winningHit(hits, winnerId, rallyEndUs)
  const losing = losingHit(hits, winnerId, rallyEndUs)
  return hits.map((hit, index) => {
    if (hit.outcome !== 'unknown' || !hit.team_id) return hit
    const next = hits[index + 1]
    if (index === winning) return { ...hit, outcome: 'won' }
    if (index === losing) return { ...hit, outcome: 'lost' }
    if (hit.action_key !== 'receive') return hit
    if (next?.team_id === hit.team_id) return { ...hit, outcome: 'won' }
    return !next && hit.team_id !== winnerId ? { ...hit, outcome: 'lost' } : hit
  })
}

/** Speed and height of the ball the engine measured at a contact, when it could. */
export function contactBall3d(evidence: unknown) {
  const root = evidence && typeof evidence === 'object' ? (evidence as Record<string, unknown>) : {}
  const ball =
    root.ball_3d && typeof root.ball_3d === 'object'
      ? (root.ball_3d as Record<string, unknown>)
      : {}
  const number = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : null
  // Shares of the court: below 0 or above 1 is outside.
  const place = (value: unknown) => {
    const at = (value ?? {}) as { x?: unknown; y?: unknown }
    const x = number(at.x)
    const y = number(at.y)
    return x !== null && y !== null ? { x, y } : null
  }
  return {
    height_m: number(ball.height_m),
    speed_mps: number(ball.speed_after_mps),
    speed_measured: ball.speed_method === 'sight_lines_v1',
    court: place(ball.court_pos),
    /** Where it came down after the last touch. */
    lands: place((ball.lands as { court_pos?: unknown } | null | undefined)?.court_pos),
  }
}

const coachAnalysisRunSelect = {
  id: true,
  analysisVersion: true,
  identityMappingCompletedAt: true,
  tracks: {
    select: {
      trackId: true,
      courtSide: true,
      firstFrame: true,
      lastFrame: true,
      metadata: true,
      identityAssignments: {
        take: 1,
        select: {
          rosterEntryId: true,
          source: true,
          confidence: true,
          identityRevision: true,
          pendingCorrectionMode: true,
        },
      },
    },
  },
  reidEvidenceSets: {
    where: { status: 'READY' },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: {
      tracklets: {
        select: {
          canonicalTrackId: true,
          associationDecisions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { confidence: true },
          },
          activeProjection: {
            select: {
              assignmentRevision: {
                select: {
                  personClusterId: true,
                  rosterEntryId: true,
                  source: true,
                  revision: true,
                  personCluster: { select: { teamId: true, label: true } },
                },
              },
            },
          },
          previews: {
            where: { status: 'READY' },
            orderBy: { readyAt: 'desc' },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
  contactActorCorrections: { select: { keyPointId: true, trackId: true } },
  contactAssociationJobs: {
    where: {
      status: { in: [JobStatus.QUEUED, JobStatus.RUNNING, JobStatus.COMPLETED, JobStatus.FAILED] },
    },
    orderBy: [{ reviewRevision: 'desc' as const }, { createdAt: 'desc' as const }],
    select: {
      keyPointId: true,
      status: true,
      projection: { select: { trackId: true, confidence: true, observationFrameIndex: true } },
    },
  },
  contactTimeCorrections: { select: { keyPointId: true, frameIndex: true } },
  contactEdits: {
    select: {
      contactId: true,
      baseKeyPointId: true,
      frameIndex: true,
      trackId: true,
      deleted: true,
    },
  },
  actionCorrections: { select: { frameIndex: true, trackId: true, action: true } },
  contactEvents: {
    select: {
      keyPointId: true,
      sequenceIndex: true,
      detectionEvidence: true,
      anchorFrameIndex: true,
      resolvedFrameIndex: true,
      anchorTimeUs: true,
      associationState: true,
      qualityFlags: true,
      representativePositions: { select: { trackId: true, courtX: true, courtY: true } },
      actors: {
        select: {
          trackId: true,
          associationConfidence: true,
          action: true,
          courtX: true,
          courtY: true,
        },
      },
    },
  },
  segments: {
    select: {
      renderState: true,
      startKeyPointId: true,
      endKeyPointId: true,
      positions: {
        select: { endpoint: true, trackId: true, courtX: true, courtY: true },
      },
    },
  },
} satisfies Prisma.AnalysisRunSelect

/** Same rows without what only the track list shows: presence ranges, previews, cluster names. */
const summaryAnalysisRunSelect = {
  ...coachAnalysisRunSelect,
  tracks: {
    select: {
      trackId: true,
      courtSide: true,
      identityAssignments: { take: 1, select: { rosterEntryId: true } },
    },
  },
  reidEvidenceSets: {
    ...coachAnalysisRunSelect.reidEvidenceSets,
    select: {
      tracklets: {
        select: {
          canonicalTrackId: true,
          activeProjection: {
            select: { assignmentRevision: { select: { rosterEntryId: true } } },
          },
        },
      },
    },
  },
} satisfies Prisma.AnalysisRunSelect

/** First match wins, as with `Array.find`. */
function firstBy<T, K>(items: Iterable<T>, keyOf: (item: T) => K) {
  const result = new Map<K, T>()
  for (const item of items) {
    const key = keyOf(item)
    if (!result.has(key)) result.set(key, item)
  }
  return result
}

export async function getCoachMatchAnalytics(
  database: PrismaClient,
  input: {
    matchId: string
    userId: string
    role: UserRole
    profile?: 'full' | 'tracks' | 'summary'
  },
) {
  const withTracks = input.profile !== 'summary'
  // The fields the summary leaves out are read only when `withTracks` is set.
  const analysisRunSelect = withTracks
    ? coachAnalysisRunSelect
    : (summaryAnalysisRunSelect as unknown as typeof coachAnalysisRunSelect)
  const match = await database.match.findFirst({
    where: {
      id: input.matchId,
      ...(input.role === UserRole.ADMIN ? {} : { members: { some: { userId: input.userId } } }),
    },
    select: {
      id: true,
      title: true,
      identityRevision: true,
      sets: {
        orderBy: { setNumber: 'asc' },
        select: {
          id: true,
          setNumber: true,
          status: true,
          winningTeamId: true,
          winningRallyId: true,
        },
      },
      matchTeams: { select: { team: { select: { id: true, name: true, shortName: true } } } },
      courtSideSwapMarkers: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          effectiveRallyId: true,
          leftTeamId: true,
          rightTeamId: true,
        },
      },
      rosterEntries: {
        where: { active: true },
        orderBy: [{ teamId: 'asc' }, { jerseyNumber: 'asc' }],
        select: {
          id: true,
          teamId: true,
          jerseyNumber: true,
          position: true,
          displayNameSnapshot: true,
          player: { select: { name: true } },
        },
      },
      rallies: {
        where: { activeSubmissionId: { not: null }, voidedAt: null },
        orderBy: [{ set: { setNumber: 'asc' } }, { ordinal: 'asc' }],
        select: {
          id: true,
          ordinal: true,
          createdAt: true,
          scoreResolutionState: true,
          scoringCourtSide: true,
          scoringTeamId: true,
          set: { select: { setNumber: true } },
          activeSubmission: {
            select: {
              id: true,
              scoreResolutionState: true,
              scoringCourtSide: true,
              scoringTeamId: true,
              autoScoringCourtSide: true,
              autoScoringBasis: true,
              leftTeamId: true,
              rightTeamId: true,
              analysisSourceRunId: true,
              clipPreRollUs: true,
              boundaries: {
                orderBy: { kind: 'asc' },
                select: { kind: true, captureTimeUs: true },
              },
              keyPoints: {
                orderBy: { sequenceIndex: 'asc' },
                select: { markerKind: true, captureTimeUs: true },
              },
              ballEvents: {
                orderBy: { ordinal: 'asc' },
                select: {
                  submissionKeyPointId: true,
                  ordinal: true,
                  kind: true,
                  result: true,
                  actorRosterEntryId: true,
                  submissionKeyPoint: { select: { captureTimeUs: true } },
                },
              },
              clipJobs: {
                where: { status: JobStatus.COMPLETED },
                orderBy: { completedAt: 'desc' },
                take: 1,
                select: {
                  keyPointMappings: {
                    select: { submissionKeyPointId: true, clipFrameIndex: true, clipTimeUs: true },
                  },
                },
              },
              analysisRuns: {
                where: { status: JobStatus.COMPLETED },
                orderBy: { activatedAt: 'desc' },
                take: 1,
                select: analysisRunSelect,
              },
              analysisSourceRun: { select: analysisRunSelect },
            },
          },
        },
      },
    },
  })
  if (!match) return null
  const teams = match.matchTeams.map(entry => entry.team)
  const rallies = match.rallies.flatMap(rally =>
    rally.activeSubmission ? [{ ...rally, submission: rally.activeSubmission }] : [],
  )
  const rallyStartTimeUs = (rally: (typeof rallies)[number]) => {
    const startBoundary = (rally.submission.boundaries ?? []).find(
      boundary => boundary.kind.toUpperCase() === 'START',
    )
    if (startBoundary) return startBoundary.captureTimeUs
    const servicePoint = (rally.submission.keyPoints ?? []).find(
      point => point.markerKind.toUpperCase() === 'SERVICE',
    )
    if (servicePoint) return servicePoint.captureTimeUs
    return (rally.submission.keyPoints ?? []).reduce<bigint | null>(
      (earliest, point) =>
        earliest === null || point.captureTimeUs < earliest ? point.captureTimeUs : earliest,
      null,
    )
  }
  const matchProjection = projectCanonicalMatch({
    sets: match.sets,
    courtSideBoundaries: match.courtSideSwapMarkers ?? [],
    segments: rallies.map(rally => ({
      id: rally.id,
      rawSetNumber: rally.set.setNumber,
      rawOrdinal: rally.ordinal,
      startCaptureTimeUs: rallyStartTimeUs(rally),
      createdAt: rally.createdAt,
      submitted: true,
      scoreResolutionState: rally.scoreResolutionState ?? rally.submission.scoreResolutionState,
      scoringCourtSide: rally.scoringCourtSide ?? rally.submission.scoringCourtSide,
      scoringTeamId: rally.scoringTeamId ?? rally.submission.scoringTeamId,
      autoScoringCourtSide: rally.submission.autoScoringCourtSide,
      autoScoringBasis: rally.submission.autoScoringBasis,
      baseLeftTeamId: rally.submission.leftTeamId,
      baseRightTeamId: rally.submission.rightTeamId,
    })),
  })
  /** Teams change sides during a match, so the stored submission alone is not enough. */
  const sidesForRally = (rally: (typeof rallies)[number]) => {
    const projected = matchProjection.segmentById.get(rally.id)
    return {
      left: projected?.leftTeamId ?? rally.submission.leftTeamId,
      right: projected?.rightTeamId ?? rally.submission.rightTeamId,
    }
  }
  const setNumberForRally = (rallyId: string) =>
    matchProjection.segmentById.get(rallyId)?.setNumber ?? 1
  const displayRallyOrdinalById = new Map(
    [...matchProjection.segmentById].map(([id, projection]) => [id, projection.ordinal]),
  )
  /** Warming up between the sets is in nobody's statistics. */
  const played = rallies.filter(rally => !matchProjection.segmentById.get(rally.id)?.notPlayed)
  const analyzed = rallies.flatMap(rally => {
    const activeRun = rally.submission.analysisRuns[0] ?? null
    const run = activeRun ?? rally.submission.analysisSourceRun
    return run ? [{ rally, run, usesSourceAnalysis: activeRun === null }] : []
  })
  const kinds = await readHitKinds(
    database,
    analyzed.map(entry => entry.run.id),
  )
  const events = analyzed.flatMap(entry => {
    const explicitByOrdinal = new Map(
      entry.rally.submission.ballEvents.map(event => [event.ordinal, event]),
    )
    const submissionFrameByPoint = new Map(
      entry.rally.submission.clipJobs?.[0]?.keyPointMappings.map(mapping => [
        mapping.submissionKeyPointId,
        mapping.clipFrameIndex,
      ]) ?? [],
    )
    const corrections = new Map(
      entry.run.contactActorCorrections.map(correction => [
        correction.keyPointId,
        correction.trackId,
      ]),
    )
    const timeCorrections = new Map(
      (entry.run.contactTimeCorrections ?? []).map(correction => [
        correction.keyPointId,
        correction.frameIndex,
      ]),
    )
    const latestAssociationByPoint = new Map<
      string,
      (typeof entry.run.contactAssociationJobs)[number]
    >()
    for (const job of entry.run.contactAssociationJobs ?? [])
      if (!latestAssociationByPoint.has(job.keyPointId))
        latestAssociationByPoint.set(job.keyPointId, job)
    const edits = new Map((entry.run.contactEdits ?? []).map(edit => [edit.contactId, edit]))
    const actionCorrections = new Map(
      (entry.run.actionCorrections ?? []).map(correction => [
        `${correction.frameIndex}:${correction.trackId}`,
        correction.action,
      ]),
    )
    const baseEvents = entry.run.contactEvents
      .filter(event => !edits.get(event.keyPointId)?.deleted)
      .map(event => {
        const explicit = explicitByOrdinal.get(event.sequenceIndex + 1)
        const submissionFrame = entry.usesSourceAnalysis
          ? submissionFrameByPoint.get(explicit?.submissionKeyPointId ?? '')
          : undefined
        const correctedTrackId = corrections.get(event.keyPointId)
        const hasCorrection = corrections.has(event.keyPointId)
        const associationJob =
          (explicit ? latestAssociationByPoint.get(explicit.submissionKeyPointId) : undefined) ??
          latestAssociationByPoint.get(event.keyPointId)
        const associationProjection =
          associationJob?.status === JobStatus.COMPLETED ? associationJob.projection : null
        const frameIndex =
          submissionFrame ??
          timeCorrections.get(event.keyPointId) ??
          event.resolvedFrameIndex ??
          event.anchorFrameIndex
        const effectiveTrackId = hasCorrection
          ? (correctedTrackId ?? null)
          : associationProjection
            ? associationProjection.trackId
            : event.associationState === 'RESOLVED_SINGLE'
              ? (event.actors
                  .toSorted(
                    (left, right) =>
                      (right.associationConfidence ?? -1) - (left.associationConfidence ?? -1),
                  )
                  .at(0)?.trackId ?? null)
              : null
        const selectedActors =
          effectiveTrackId === null
            ? []
            : [
                (submissionFrame === undefined
                  ? event.actors.find(actor => actor.trackId === effectiveTrackId)
                  : undefined) ?? {
                  trackId: effectiveTrackId,
                  associationConfidence: associationProjection?.confidence ?? null,
                  action: null,
                  courtX: null,
                  courtY: null,
                },
              ]
        const actors = selectedActors.map(actor => ({
          ...actor,
          action: actionCorrections.get(`${frameIndex}:${actor.trackId}`) ?? actor.action,
        }))
        return {
          ...event,
          frameIndex,
          actors,
          actorCorrected: hasCorrection,
          representativePositions:
            submissionFrame !== undefined
              ? []
              : effectiveTrackId === null
                ? event.representativePositions.filter(position => position.trackId === null)
                : event.representativePositions.filter(
                    position => position.trackId === effectiveTrackId,
                  ),
          associationState:
            hasCorrection || associationProjection
              ? effectiveTrackId === null
                ? ('NO_PLAYER' as const)
                : ('RESOLVED_SINGLE' as const)
              : effectiveTrackId === null
                ? event.associationState === 'RESOLVED_SINGLE'
                  ? ('NO_PLAYER' as const)
                  : event.associationState
                : ('RESOLVED_SINGLE' as const),
          qualityFlags: [
            ...event.qualityFlags,
            ...(associationProjection ? ['contact_association_projection'] : []),
            ...(submissionFrame !== undefined ? ['submission_timing_projection'] : []),
          ],
          runId: entry.run.id,
          rallyId: entry.rally.id,
        }
      })
    const manualEvents = (entry.run.contactEdits ?? [])
      .filter(edit => !edit.baseKeyPointId && !edit.deleted)
      .map(edit => {
        const associationJob = latestAssociationByPoint.get(edit.contactId)
        const associationProjection =
          associationJob?.status === JobStatus.COMPLETED ? associationJob.projection : null
        const effectiveTrackId = edit.trackId ?? associationProjection?.trackId ?? null
        return {
          keyPointId: edit.contactId,
          sequenceIndex: null,
          actorCorrected: false,
          detectionEvidence: null,
          anchorFrameIndex: edit.frameIndex,
          resolvedFrameIndex: edit.frameIndex,
          frameIndex: edit.frameIndex,
          associationState:
            effectiveTrackId === null ? ('NO_PLAYER' as const) : ('RESOLVED_SINGLE' as const),
          qualityFlags: [
            'manual_contact',
            ...(associationProjection ? ['contact_association_projection'] : []),
          ],
          representativePositions: [] as Array<{
            trackId: number | null
            courtX: number
            courtY: number
          }>,
          actors:
            effectiveTrackId === null
              ? []
              : [
                  {
                    trackId: effectiveTrackId,
                    associationConfidence: associationProjection?.confidence ?? null,
                    action: actionCorrections.get(`${edit.frameIndex}:${effectiveTrackId}`) ?? null,
                    courtX: null,
                    courtY: null,
                  },
                ],
          runId: entry.run.id,
          rallyId: entry.rally.id,
        }
      })
    return [...baseEvents, ...manualEvents].sort((left, right) =>
      Number(left.frameIndex - right.frameIndex),
    )
  })
  const eventsByRally = new Map<string, typeof events>()
  for (const event of events) {
    const items = eventsByRally.get(event.rallyId)
    if (items) items.push(event)
    else eventsByRally.set(event.rallyId, [event])
  }
  /* By their place now: a hit that was added or taken out moves the ones behind it. */
  const eventAt = (rallyId: string, ordinal: number) => eventsByRally.get(rallyId)?.[ordinal - 1]
  const analyzedByRally = firstBy(analyzed, entry => entry.rally.id)
  const humanBallEvents = played.flatMap(rally => {
    const effectiveEvents = eventsByRally.get(rally.id) ?? []
    if (!effectiveEvents.length)
      return (rally.submission.ballEvents ?? []).map(event => ({
        ...event,
        rallyId: rally.id,
        setNumber: setNumberForRally(rally.id),
        submission: rally.submission,
      }))
    return effectiveEvents.map((sourceEvent, index) => {
      const explicit =
        sourceEvent.sequenceIndex === null
          ? undefined
          : rally.submission.ballEvents.find(
              event => event.ordinal === sourceEvent.sequenceIndex! + 1,
            )
      return {
        ordinal: index + 1,
        // What the engine saw beats the place in the order: a serve can be missed.
        kind:
          explicit?.kind ??
          (hitterActionKey(sourceEvent.actors[0]?.action)
            ? ('CONTACT' as const)
            : index === 0
              ? ('SERVE' as const)
              : ('CONTACT' as const)),
        result: explicit?.result ?? null,
        actorRosterEntryId: explicit?.actorRosterEntryId ?? null,
        submissionKeyPointId: explicit?.submissionKeyPointId ?? null,
        submissionKeyPoint: explicit?.submissionKeyPoint ?? {
          captureTimeUs: sourceEvent.frameIndex,
        },
        rallyId: rally.id,
        setNumber: setNumberForRally(rally.id),
        submission: rally.submission,
      }
    })
  })
  const actors = events.flatMap(event =>
    event.actors.map(actor => ({ ...actor, runId: event.runId, rallyId: event.rallyId })),
  )
  const trackAssignments = new Map<string, string>()
  const rosterTracks = new Map<string, number>()
  const unassignedTracks: Array<{
    analysis_run_id: string
    track_id: number
    rally_id: string
    set_number: number
    rally_ordinal: number
  }> = []
  const trackletsByRun = new Map(
    analyzed.map(entry => [
      entry.run.id,
      firstBy(
        entry.run.reidEvidenceSets?.[0]?.tracklets ?? [],
        candidate => candidate.canonicalTrackId,
      ),
    ]),
  )
  for (const entry of analyzed)
    for (const track of entry.run.tracks) {
      const tracklet = trackletsByRun.get(entry.run.id)?.get(track.trackId)
      const rosterEntryId =
        tracklet?.activeProjection?.assignmentRevision.rosterEntryId ??
        track.identityAssignments[0]?.rosterEntryId ??
        null
      if (rosterEntryId) {
        trackAssignments.set(`${entry.run.id}:${track.trackId}`, rosterEntryId)
        // coach-replay selects the last track in ascending ID order for an explicit owner.
        const key = `${entry.run.id}:${rosterEntryId}`
        rosterTracks.set(key, Math.max(track.trackId, rosterTracks.get(key) ?? track.trackId))
      } else
        unassignedTracks.push({
          analysis_run_id: entry.run.id,
          track_id: track.trackId,
          rally_id: entry.rally.id,
          set_number: setNumberForRally(entry.rally.id),
          rally_ordinal: displayRallyOrdinalById.get(entry.rally.id) ?? entry.rally.ordinal,
        })
    }
  const rallyById = new Map(rallies.map(rally => [rally.id, rally]))
  const pathPosition = (
    positions: Array<{ trackId: number | null; courtX: number; courtY: number }>,
    trackId: number | null,
  ) =>
    positions.find(position => position.trackId === trackId) ??
    positions.find(position => position.trackId === null) ??
    positions[0] ??
    null
  /** A later correction wins over the name from the annotation, as in the replay. */
  const hitterOf = (
    event: { actorRosterEntryId: string | null },
    sourceEvent: (typeof events)[number] | undefined,
    runId: string | undefined,
  ) => {
    const trackId = sourceEvent?.actors[0]?.trackId ?? null
    const trackPlayer =
      runId && trackId !== null ? (trackAssignments.get(`${runId}:${trackId}`) ?? null) : null
    if (!sourceEvent?.actorCorrected) return event.actorRosterEntryId ?? trackPlayer
    return trackId === null ? null : (trackPlayer ?? event.actorRosterEntryId)
  }
  const rosterById = new Map(match.rosterEntries.map(entry => [entry.id, entry]))
  const actionEvents = humanBallEvents.map(event => {
    const rally = rallyById.get(event.rallyId)
    const analysis = analyzedByRally.get(event.rallyId)
    const sourceEvent = eventAt(event.rallyId, event.ordinal)
    const rosterEntryId = hitterOf(event, sourceEvent, analysis?.run.id)
    // The replay and the reel must use the same run-local track for a named contact.
    const detected = sourceEvent?.actors[0]
    const ownerTrack =
      analysis && !sourceEvent?.actorCorrected && event.actorRosterEntryId
        ? rosterTracks.get(`${analysis.run.id}:${event.actorRosterEntryId}`)
        : undefined
    const trackId = ownerTrack ?? detected?.trackId ?? null
    const providerSemantic = providerContactSemantic(sourceEvent?.detectionEvidence)
    const submissionKeyPointId = event.submissionKeyPointId ?? null
    const path = analysis?.run.segments.find(segment =>
      [sourceEvent?.keyPointId, submissionKeyPointId].includes(segment.startKeyPointId),
    )
    const startPosition = path
      ? pathPosition(
          path.positions.filter(position => position.endpoint === 'START'),
          trackId,
        )
      : null
    const endPosition = path
      ? pathPosition(
          path.positions.filter(position => position.endpoint === 'END'),
          trackId,
        )
      : null
    const correctedKind =
      analysis && sourceEvent ? kinds.get(analysis.run.id)?.get(sourceEvent.keyPointId) : undefined
    const actionKey =
      correctedKind ??
      providerSemantic?.actionKey ??
      (event.kind === 'CONTACT'
        ? (hitterActionKey(sourceEvent?.actors[0]?.action) ?? 'hit')
        : event.kind.toLowerCase())
    const trackSide =
      analysis && trackId !== null
        ? analysis.run.tracks.find(track => track.trackId === trackId)?.courtSide.toLowerCase()
        : undefined
    const sides = rally && sidesForRally(rally)
    // Use the same player as the replay, including corrections. A nearby track can be on the
    // wrong side of the net, and a manually identified hitter need not have any track at all.
    const rosterTeam = rosterEntryId && rosterById.get(rosterEntryId)?.teamId
    const rosterSide =
      rosterTeam && sides
        ? rosterTeam === sides.left
          ? 'left'
          : rosterTeam === sides.right
            ? 'right'
            : null
        : null
    const courtSide =
      rosterSide ??
      (trackSide === 'left' || trackSide === 'right'
        ? trackSide
        : (providerSemantic?.courtSide ?? sideOfPosition(sourceEvent?.actors[0]?.courtX)))
    const teamId = (courtSide && sides?.[courtSide]) ?? null
    const sourceAnchorTimeUs =
      sourceEvent && 'anchorTimeUs' in sourceEvent ? sourceEvent.anchorTimeUs : null
    // A cut may already be playable while its analysis is still queued.
    const anchor =
      sourceAnchorTimeUs ??
      rally?.submission.clipJobs?.[0]?.keyPointMappings.find(
        mapping => mapping.submissionKeyPointId === submissionKeyPointId,
      )?.clipTimeUs ??
      event.submissionKeyPoint.captureTimeUs
    return {
      id: `ball:${event.rallyId}:${event.ordinal}`,
      inferredContact:
        event.kind === 'CONTACT' &&
        !correctedKind &&
        !event.actorRosterEntryId &&
        !sourceEvent?.actorCorrected,
      rally_id: event.rallyId,
      set_number: setNumberForRally(event.rallyId),
      rally_ordinal: rally ? (displayRallyOrdinalById.get(rally.id) ?? rally.ordinal) : 0,
      analysis_run_id: analysis?.run.id ?? null,
      track_id: trackId,
      roster_entry_id: rosterEntryId,
      team_id: teamId,
      anchor_time_us: anchor.toString(),
      action_key: actionKey,
      action_label: actionKey === 'hit' ? 'HIT' : actionKey.toUpperCase(),
      action_confidence:
        detected?.trackId === trackId ? (detected.associationConfidence ?? null) : null,
      result_key: event.result?.toLowerCase() ?? null,
      ball_3d: contactBall3d(sourceEvent?.detectionEvidence),
      route_start: startPosition ? { x: startPosition.courtX, y: startPosition.courtY } : null,
      route_end: endPosition ? { x: endPosition.courtX, y: endPosition.courtY } : null,
      court_side: courtSide,
      outcome: event.result === 'SUCCESS' ? 'won' : event.result === 'FAILURE' ? 'lost' : 'unknown',
    }
  })
  const scoredEvents = played.flatMap(rally => {
    const hits = nameFirstTouches(actionEvents.filter(event => event.rally_id === rally.id))
    const winnerId = matchProjection.segmentById.get(rally.id)?.scoringTeamId ?? null
    const times = (rally.submission.boundaries ?? []).map(boundary => boundary.captureTimeUs)
    const endUs =
      times.length > 1 && analyzedByRally.has(rally.id)
        ? Number(
            times.reduce((a, b) => (a > b ? a : b)) - times.reduce((a, b) => (a < b ? a : b)),
          ) + Number(rally.submission.clipPreRollUs ?? 0n)
        : null
    const winning = winningHit(hits, winnerId, endUs)
    return inferHitOutcomes(
      hits,
      // Hits a person judged keep their own statistics; only untouched rallies are filled in.
      rally.submission.ballEvents.some(event => event.result !== null) ? null : winnerId,
      endUs,
    ).map(({ inferredContact: _inferred, ...event }, index) => ({
      ...event,
      wins_rally: index === winning,
    }))
  })
  const playerContacts = new Map<string, number>()
  const playerRallies = new Map<string, Set<string>>()
  const playerActions = new Map<string, Record<string, number>>()
  const playerHeatmaps = new Map<
    string,
    Array<{ x: number; y: number; rally_id: string; set_number: number; action: string | null }>
  >()
  for (const event of humanBallEvents) {
    const analysis = analyzedByRally.get(event.rallyId)
    const sourceEvent = eventAt(event.rallyId, event.ordinal)
    const rosterId = hitterOf(event, sourceEvent, analysis?.run.id)
    if (!rosterId) continue
    playerContacts.set(rosterId, (playerContacts.get(rosterId) ?? 0) + 1)
    const rallySet = playerRallies.get(rosterId) ?? new Set<string>()
    rallySet.add(event.rallyId)
    playerRallies.set(rosterId, rallySet)
    const counts = playerActions.get(rosterId) ?? {}
    const category =
      (event.kind === 'CONTACT' ? hitterActionKey(sourceEvent?.actors[0]?.action) : null) ??
      event.kind.toLowerCase()
    counts[category] = (counts[category] ?? 0) + 1
    playerActions.set(rosterId, counts)
    const actorPosition = sourceEvent?.actors[0]
    const position =
      actorPosition?.courtX != null && actorPosition?.courtY != null
        ? { courtX: actorPosition.courtX, courtY: actorPosition.courtY }
        : sourceEvent?.representativePositions[0]
    if (position) {
      const roster = rosterById.get(rosterId)
      const played = rallyById.get(event.rallyId)
      const flip =
        roster?.teamId === (played ? sidesForRally(played).right : event.submission.rightTeamId)
      const samples = playerHeatmaps.get(rosterId) ?? []
      samples.push({
        x: flip ? 1 - position.courtX : position.courtX,
        y: flip ? 1 - position.courtY : position.courtY,
        rally_id: event.rallyId,
        set_number: setNumberForRally(event.rallyId),
        action: category,
      })
      playerHeatmaps.set(rosterId, samples)
    }
  }
  const associationQuality = quality(events.map(event => event.associationState.toLowerCase()))
  const eventQualityFlags = quality(events.flatMap(event => event.qualityFlags))
  const scoringTeamIdForRally = (rallyId: string) =>
    matchProjection.segmentById.get(rallyId)?.scoringTeamId ?? null
  const scoreResolutionForRally = (rally: (typeof rallies)[number]) =>
    scoringTeamIdForRally(rally.id)
      ? 'resolved'
      : (rally.scoreResolutionState ?? rally.submission.scoreResolutionState).toLowerCase()
  const resolvedRallies = played.filter(rally => scoringTeamIdForRally(rally.id) !== null)
  const unknownRallies = played.length - resolvedRallies.length
  const courtSamples = events.reduce(
    (sum, event) =>
      sum +
      event.representativePositions.length +
      event.actors.filter(actor => actor.courtX !== null && actor.courtY !== null).length,
    0,
  )
  const completePaths = analyzed
    .flatMap(entry => entry.run.segments)
    .filter(path => path.renderState === 'COMPLETE').length
  const pathCount = analyzed.reduce((sum, entry) => sum + entry.run.segments.length, 0)
  const actionSamples = actors.filter(actor => actor.action !== null).length
  const humanBallEventSamples = humanBallEvents.length
  const ballEventCountByRally = new Map<string, number>()
  for (const event of humanBallEvents)
    ballEventCountByRally.set(event.rallyId, (ballEventCountByRally.get(event.rallyId) ?? 0) + 1)
  const assignedTracks = Array.from(trackAssignments).length
  const totalTracks = analyzed.reduce((sum, entry) => sum + entry.run.tracks.length, 0)
  return {
    schema_version: '1.1.0',
    match: { id: match.id, title: match.title },
    identity_revision: match.identityRevision.toString(),
    feature_availability: {
      identity: assignedTracks > 0,
      action: actionSamples > 0,
      ball_events: humanBallEventSamples > 0,
      court_positions: courtSamples > 0,
    },
    metrics: {
      rally_count: metric(
        rallies.length,
        rallies.length,
        0,
        unknownRallies,
        { resolved: resolvedRallies.length, unknown: unknownRallies },
        ['immutable_submission'],
      ),
      resolved_rally_win_rate: metric(
        resolvedRallies.length ? resolvedRallies.length / rallies.length : 0,
        resolvedRallies.length,
        0,
        unknownRallies,
        { resolved: resolvedRallies.length, unknown: unknownRallies },
        ['immutable_submission', 'resolved_outcome'],
      ),
      contact_event_count: metric(
        humanBallEventSamples || events.length,
        humanBallEventSamples || events.length,
        0,
        0,
        humanBallEventSamples
          ? quality(humanBallEvents.map(event => event.kind.toLowerCase()))
          : associationQuality,
        [humanBallEventSamples ? 'human_ball_event' : 'analysis_result'],
      ),
      human_ball_event_samples: metric(
        humanBallEventSamples,
        humanBallEventSamples,
        0,
        0,
        quality(humanBallEvents.map(event => event.kind.toLowerCase())),
        ['human_ball_event'],
      ),
      participant_event_count: metric(
        actors.length,
        actors.length,
        events.filter(event => event.actors.length === 0).length,
        0,
        eventQualityFlags,
        ['analysis_result', 'contact_association'],
      ),
      court_position_samples: metric(
        courtSamples,
        courtSamples,
        events.filter(
          event =>
            event.representativePositions.length === 0 &&
            !event.actors.some(actor => actor.courtX !== null && actor.courtY !== null),
        ).length,
        0,
        eventQualityFlags,
        ['analysis_result', 'court_pos'],
      ),
      complete_path_rate: metric(
        pathCount ? completePaths / pathCount : 0,
        pathCount,
        pathCount - completePaths,
        0,
        quality(
          analyzed.flatMap(entry => entry.run.segments.map(path => path.renderState.toLowerCase())),
        ),
        ['analysis_result', 'court_pos'],
      ),
      identity_coverage: metric(
        totalTracks ? assignedTracks / totalTracks : 0,
        totalTracks,
        totalTracks - assignedTracks,
        0,
        { assigned: assignedTracks, unassigned: totalTracks - assignedTracks },
        ['manual_identity_mapping'],
      ),
      action_samples: metric(actionSamples, actionSamples, actors.length - actionSamples, 0, {}, [
        'provider_action_extension',
      ]),
    },
    teams: teams.map(team => {
      const won = resolvedRallies.filter(
        rally => scoringTeamIdForRally(rally.id) === team.id,
      ).length
      return {
        ...team,
        wins: won,
        losses: resolvedRallies.length - won,
        unknown: unknownRallies,
        sample_count: resolvedRallies.length,
      }
    }),
    sets: [...new Set(rallies.map(rally => setNumberForRally(rally.id)))].map(setNumber => {
      const items = rallies.filter(rally => setNumberForRally(rally.id) === setNumber)
      return {
        set_number: setNumber,
        rally_count: items.length,
        resolved_count: items.filter(rally => scoringTeamIdForRally(rally.id) !== null).length,
        unknown_count: items.filter(rally => scoringTeamIdForRally(rally.id) === null).length,
        team_points: Object.fromEntries(
          teams.map(team => [
            team.id,
            items.filter(rally => scoringTeamIdForRally(rally.id) === team.id).length,
          ]),
        ),
      }
    }),
    rallies: [...rallies]
      .sort(
        (left, right) =>
          (displayRallyOrdinalById.get(left.id) ?? left.ordinal) -
            (displayRallyOrdinalById.get(right.id) ?? right.ordinal) ||
          left.id.localeCompare(right.id),
      )
      .map(rally => ({
        id: rally.id,
        set_number: setNumberForRally(rally.id),
        ordinal: displayRallyOrdinalById.get(rally.id) ?? rally.ordinal,
        score_resolution: scoreResolutionForRally(rally),
        scoring_team_id: scoringTeamIdForRally(rally.id),
        contact_count:
          ballEventCountByRally.get(rally.id) || (eventsByRally.get(rally.id)?.length ?? 0),
        replay_url: `/matches/${match.id}/replay/${rally.id}`,
      })),
    players: match.rosterEntries.map(entry => ({
      roster_entry_id: entry.id,
      team_id: entry.teamId,
      jersey_number: entry.jerseyNumber,
      position: entry.position,
      name: entry.displayNameSnapshot ?? entry.player?.name ?? `#${entry.jerseyNumber}`,
      contact_count: playerContacts.get(entry.id) ?? 0,
      sample_count: playerContacts.get(entry.id) ?? 0,
      rally_count: playerRallies.get(entry.id)?.size ?? 0,
      action_counts: playerActions.get(entry.id) ?? {},
      heatmap_samples: playerHeatmaps.get(entry.id) ?? [],
      error_count: null,
    })),
    tracks: (withTracks ? analyzed : []).flatMap(entry =>
      entry.run.tracks.map(track => {
        const versionedTracklet = trackletsByRun.get(entry.run.id)?.get(track.trackId)
        const versioned = versionedTracklet?.activeProjection?.assignmentRevision
        const materialized = track.identityAssignments[0]
        const effectiveRosterEntryId =
          versioned?.rosterEntryId ?? materialized?.rosterEntryId ?? null
        return {
          analysis_run_id: entry.run.id,
          rally_id: entry.rally.id,
          set_number: setNumberForRally(entry.rally.id),
          rally_ordinal: displayRallyOrdinalById.get(entry.rally.id) ?? entry.rally.ordinal,
          track_id: track.trackId,
          team_id:
            track.courtSide === 'LEFT'
              ? sidesForRally(entry.rally).left
              : track.courtSide === 'RIGHT'
                ? sidesForRally(entry.rally).right
                : null,
          court_side: track.courtSide.toLowerCase(),
          first_frame_index: track.firstFrame.toString(),
          last_frame_index: track.lastFrame.toString(),
          observed_frame_ranges: observedFrameRangesForOutput(track.metadata),
          roster_entry_id: effectiveRosterEntryId,
          gid_id: versioned?.personClusterId ?? null,
          gid_team_id: versioned?.personCluster?.teamId ?? null,
          gid_slot_index: null,
          gid_label: versioned?.personClusterId
            ? (versioned.personCluster?.label ?? `GID ${versioned.personClusterId.slice(0, 8)}`)
            : null,
          identity_source:
            versioned?.source.toLowerCase() ?? materialized?.source.toLowerCase() ?? null,
          identity_confidence:
            versionedTracklet?.associationDecisions[0]?.confidence ??
            materialized?.confidence ??
            null,
          identity_revision:
            versioned?.revision.toString() ?? materialized?.identityRevision?.toString() ?? null,
          identity_evidence_state: versioned
            ? 'ready'
            : materialized?.pendingCorrectionMode
              ? 'pending'
              : 'unavailable',
          manual_required: !effectiveRosterEntryId,
          identity_preview_url: versionedTracklet?.previews[0]
            ? `/api/v1/reid/previews/${versionedTracklet.previews[0].id}`
            : null,
          reid_model: null,
          identity_mapping_completed: Boolean(entry.run.identityMappingCompletedAt),
        }
      }),
    ),
    unassigned_tracks: (input.profile ?? 'full') === 'full' ? unassignedTracks : [],
    action_events: scoredEvents,
  }
}

/** Takes back what the earlier matching by looks said about these people. */
async function dropLookalikeNames(
  tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0],
  analysisRunId: string,
  trackIds: number[],
) {
  await tx.reidActiveProjection.deleteMany({
    where: { analysisRunId, tracklet: { canonicalTrackId: { in: trackIds } } },
  })
}

export async function assignTrackIdentity(
  database: PrismaClient,
  input: {
    analysisRunId: string
    trackId: number
    rosterEntryId: string
    userId: string
    role: UserRole
  },
) {
  if (
    input.role !== UserRole.ADMIN &&
    input.role !== UserRole.OPERATOR &&
    input.role !== UserRole.COACH
  )
    throw new Error('FORBIDDEN')
  const run = await database.analysisRun.findUnique({
    where: { id: input.analysisRunId },
    select: { submission: { select: { rally: { select: { matchId: true } } } } },
  })
  if (!run) throw new Error('NOT_FOUND')
  const projection = await loadCanonicalMatchProjection(database, run.submission.rally.matchId)
  return database.$transaction(async tx => {
    const track = await tx.analysisTrack.findUnique({
      where: {
        analysisRunId_trackId: { analysisRunId: input.analysisRunId, trackId: input.trackId },
      },
      select: {
        courtSide: true,
        firstFrame: true,
        lastFrame: true,
        metadata: true,
        analysisRun: {
          select: {
            submission: {
              select: {
                leftTeamId: true,
                rightTeamId: true,
                rally: {
                  select: {
                    id: true,
                    matchId: true,
                    ordinal: true,
                    set: { select: { setNumber: true } },
                  },
                },
              },
            },
          },
        },
      },
    })
    const roster = await tx.matchRosterEntry.findUnique({
      where: { id: input.rosterEntryId },
      select: { matchId: true, teamId: true },
    })
    if (!track || !roster || roster.matchId !== track.analysisRun.submission.rally.matchId)
      throw new Error('NOT_FOUND')
    // Teams change sides; the submission only knows how they stood at first.
    const sides = projection.segmentById.get(track.analysisRun.submission.rally.id)
    const expectedTeamId =
      track.courtSide === 'LEFT'
        ? (sides?.leftTeamId ?? track.analysisRun.submission.leftTeamId)
        : track.courtSide === 'RIGHT'
          ? (sides?.rightTeamId ?? track.analysisRun.submission.rightTeamId)
          : null
    if (expectedTeamId && roster.teamId !== expectedTeamId) {
      throw new GraphQLError('所選球員不屬於此片段該場側的隊伍', {
        extensions: { code: 'ROSTER_TEAM_MISMATCH' },
      })
    }
    const member =
      input.role === UserRole.ADMIN
        ? true
        : Boolean(
            await tx.matchMember.findUnique({
              where: { matchId_userId: { matchId: roster.matchId, userId: input.userId } },
              select: { userId: true },
            }),
          )
    if (!member) throw new Error('NOT_FOUND')
    await tx.$queryRaw`SELECT id FROM "AnalysisRun" WHERE id = ${input.analysisRunId}::uuid FOR UPDATE`
    const occupied = await tx.trackIdentityAssignment.findMany({
      where: {
        analysisRunId: input.analysisRunId,
        rosterEntryId: input.rosterEntryId,
        trackId: { not: input.trackId },
      },
      select: {
        trackId: true,
        track: { select: { firstFrame: true, lastFrame: true, metadata: true } },
      },
    })
    const conflictingTrackIds = occupied
      .filter(item => observedFrameRangesOverlap(track.metadata, item.track.metadata))
      .map(item => item.trackId)
    // Nobody is in two places at once: the one named now is the player.
    const replacedTrackIds = conflictingTrackIds
    if (replacedTrackIds.length)
      await tx.trackIdentityAssignment.deleteMany({
        where: {
          analysisRunId: input.analysisRunId,
          rosterEntryId: input.rosterEntryId,
          trackId: { in: replacedTrackIds },
        },
      })
    // What a person says stands by itself. The matching by looks was right only half the time, and
    // every name started it again for the whole rest of the match.
    await dropLookalikeNames(tx, input.analysisRunId, [input.trackId, ...replacedTrackIds])
    const manual = {
      rosterEntryId: input.rosterEntryId,
      source: IdentitySource.MANUAL,
      assignedByUserId: input.userId,
      confidence: 1,
      identityRevision: null,
      pendingCorrectionMode: null,
    }
    const place = { analysisRunId: input.analysisRunId, trackId: input.trackId }
    await tx.trackIdentityAssignment.upsert({
      where: { analysisRunId_trackId: place },
      update: manual,
      create: { ...place, ...manual },
    })
    const assignment = await tx.trackIdentityAssignment.findUniqueOrThrow({
      where: {
        analysisRunId_trackId: {
          analysisRunId: input.analysisRunId,
          trackId: input.trackId,
        },
      },
    })
    return {
      schema_version: '3.0.0',
      match_id: roster.matchId,
      replaced_track_ids: replacedTrackIds,
      assignment: {
        id: assignment.id,
        analysis_run_id: assignment.analysisRunId,
        track_id: assignment.trackId,
        roster_entry_id: assignment.rosterEntryId,
        source: assignment.source.toLowerCase(),
      },
    }
  })
}

export async function clearTrackIdentity(
  database: PrismaClient,
  input: { analysisRunId: string; trackId: number; userId: string; role: UserRole },
) {
  if (
    input.role !== UserRole.ADMIN &&
    input.role !== UserRole.OPERATOR &&
    input.role !== UserRole.COACH
  )
    throw new Error('FORBIDDEN')
  return database.$transaction(async tx => {
    const track = await tx.analysisTrack.findUnique({
      where: {
        analysisRunId_trackId: { analysisRunId: input.analysisRunId, trackId: input.trackId },
      },
      select: {
        analysisRun: {
          select: { submission: { select: { rally: { select: { matchId: true } } } } },
        },
      },
    })
    if (!track) throw new Error('NOT_FOUND')
    const member =
      input.role === UserRole.ADMIN
        ? true
        : Boolean(
            await tx.matchMember.findUnique({
              where: {
                matchId_userId: {
                  matchId: track.analysisRun.submission.rally.matchId,
                  userId: input.userId,
                },
              },
              select: { userId: true },
            }),
          )
    if (!member) throw new Error('NOT_FOUND')
    await dropLookalikeNames(tx, input.analysisRunId, [input.trackId])
    await tx.trackIdentityAssignment.deleteMany({
      where: { analysisRunId: input.analysisRunId, trackId: input.trackId },
    })
    return {
      schema_version: '2.0.0',
      match_id: track.analysisRun.submission.rally.matchId,
      analysis_run_id: input.analysisRunId,
      track_id: input.trackId,
      roster_entry_id: null,
    }
  })
}
