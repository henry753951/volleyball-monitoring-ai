import type { PrismaClient } from '@volleyball-monitoring/db'

export interface CanonicalMatchSetInput {
  id: string
  setNumber: number
  status?: string
  winningTeamId: string | null
  winningRallyId?: string | null
}

export interface CanonicalMatchSegmentInput {
  id: string
  rawSetNumber: number
  rawOrdinal: number
  startCaptureTimeUs: bigint | null
  createdAt?: Date | null
  submitted: boolean
  scoreResolutionState?: string | null
  scoringCourtSide?: string | null
  scoringTeamId?: string | null
  /** The side the system worked out by itself; used only while no human decided the rally. */
  autoScoringCourtSide?: string | null
  autoScoringBasis?: string | null
  baseLeftTeamId?: string | null
  baseRightTeamId?: string | null
  sideAssignmentReversed?: boolean
}

export interface CanonicalCourtSideBoundaryInput {
  id: string
  effectiveRallyId: string
  leftTeamId: string
  rightTeamId: string
}

export interface CanonicalSegmentProjection {
  id: string
  setNumber: number
  ordinal: number
  globalOrdinal: number
  leftTeamId: string | null
  rightTeamId: string | null
  scoringCourtSide: 'left' | 'right' | null
  scoringTeamId: string | null
  /** How the system knew the winner; null for a human decision and for an unknown result. */
  scoringBasis: string | null
  /** Does not count: it has no number of its own and no point. */
  notPlayed: boolean
  leftScoreBefore: number
  rightScoreBefore: number
  leftScoreAfter: number
  rightScoreAfter: number
  officialLeftScoreBefore: number
  officialRightScoreBefore: number
  officialLeftScoreAfter: number
  officialRightScoreAfter: number
  winnerSide: 'left' | 'right' | null
  endsSet: boolean
  winnerSetId: string | null
  winningTeamId: string | null
  /** Who won the rally right after this one that the recording does not show. */
  missedPointTeamId: string | null
}

export interface CanonicalSetProjection {
  setNumber: number
  rallyIds: string[]
  winnerSetId: string | null
  winningRallyId: string | null
  winningTeamId: string | null
  leftTeamId: string | null
  rightTeamId: string | null
  leftScore: number
  rightScore: number
  previewLeftScore: number
  previewRightScore: number
}

export interface CanonicalMatchProjection {
  orderedSegmentIds: string[]
  segmentById: ReadonlyMap<string, CanonicalSegmentProjection>
  sets: CanonicalSetProjection[]
  diagnostics: {
    orphanWinnerSetIds: string[]
    duplicateWinnerRallyIds: string[]
    orphanCourtSideBoundaryIds: string[]
    duplicateCourtSideBoundaryRallyIds: string[]
  }
}

function normalized(value: string | null | undefined) {
  return value?.trim().toUpperCase() ?? ''
}

function compareSegments(left: CanonicalMatchSegmentInput, right: CanonicalMatchSegmentInput) {
  if (
    left.startCaptureTimeUs !== null &&
    right.startCaptureTimeUs !== null &&
    left.startCaptureTimeUs !== right.startCaptureTimeUs
  )
    return left.startCaptureTimeUs < right.startCaptureTimeUs ? -1 : 1
  if (left.startCaptureTimeUs !== null && right.startCaptureTimeUs === null) return -1
  if (left.startCaptureTimeUs === null && right.startCaptureTimeUs !== null) return 1
  const leftCreatedAt = left.createdAt?.getTime() ?? 0
  const rightCreatedAt = right.createdAt?.getTime() ?? 0
  return (
    leftCreatedAt - rightCreatedAt ||
    left.rawSetNumber - right.rawSetNumber ||
    left.rawOrdinal - right.rawOrdinal ||
    left.id.localeCompare(right.id)
  )
}

/** The basis of a point somebody gave by hand where the system would otherwise work it out. */
export const POINT_BY_HAND = 'manual'
/** A piece of the recording that is no rally, such as warming up between the sets. */
export const NOT_PLAYED = 'not_play'
/** The same, and a person has said so. */
export const NOT_PLAYED_BY_HAND = 'not_play_manual'
/** A person decided it: the system never works it out again. */
export const isDecidedByHand = (basis: string | null | undefined) =>
  basis === POINT_BY_HAND || basis === NOT_PLAYED_BY_HAND

/**
 * A rally that the recording does not show has no row of its own. That its point was won, and on
 * which side, stands behind the reason of the rally before it.
 */
const MISSED = /\+missed_(left|right)$/
export const withMissed = (basis: string, side: 'LEFT' | 'RIGHT' | undefined) =>
  side ? `${basis}+missed_${side.toLowerCase()}` : basis
const missedAfter = (basis: string | null | undefined) =>
  (MISSED.exec(basis ?? '')?.[1] as 'left' | 'right' | undefined) ?? null
const reasonOnly = (basis: string | null | undefined) => basis?.replace(MISSED, '') ?? null

function effectiveSides(segment: CanonicalMatchSegmentInput) {
  const leftTeamId = segment.baseLeftTeamId ?? null
  const rightTeamId = segment.baseRightTeamId ?? null
  if (!leftTeamId || !rightTeamId) return { leftTeamId, rightTeamId }
  return segment.sideAssignmentReversed
    ? { leftTeamId: rightTeamId, rightTeamId: leftTeamId }
    : { leftTeamId, rightTeamId }
}

function scoringProjection(
  segment: CanonicalMatchSegmentInput,
  sides: { leftTeamId: string | null; rightTeamId: string | null },
) {
  const resolved = normalized(segment.scoreResolutionState) === 'RESOLVED'
  if (!resolved) {
    const side = normalized(segment.autoScoringCourtSide)
    const automaticTeamId =
      side === 'LEFT' ? sides.leftTeamId : side === 'RIGHT' ? sides.rightTeamId : null
    if (!automaticTeamId) return { scoringCourtSide: null, scoringTeamId: null, scoringBasis: null }
    return {
      scoringCourtSide: side === 'LEFT' ? ('left' as const) : ('right' as const),
      scoringTeamId: automaticTeamId,
      // A point given by hand is not marked as a guess.
      scoringBasis:
        segment.autoScoringBasis === POINT_BY_HAND ? null : reasonOnly(segment.autoScoringBasis),
    }
  }

  let scoringTeamId = segment.scoringTeamId ?? null
  if (scoringTeamId !== sides.leftTeamId && scoringTeamId !== sides.rightTeamId) {
    const scoringCourtSide = normalized(segment.scoringCourtSide)
    scoringTeamId =
      scoringCourtSide === 'LEFT'
        ? sides.leftTeamId
        : scoringCourtSide === 'RIGHT'
          ? sides.rightTeamId
          : null
  }
  return {
    scoringCourtSide:
      scoringTeamId && scoringTeamId === sides.leftTeamId
        ? ('left' as const)
        : scoringTeamId && scoringTeamId === sides.rightTeamId
          ? ('right' as const)
          : null,
    scoringTeamId,
    scoringBasis: null,
  }
}

function scoreFor(teamScores: ReadonlyMap<string, number>, teamId: string | null) {
  return teamId ? (teamScores.get(teamId) ?? 0) : 0
}

/**
 * The only score/set/order projection used by backend read models.
 *
 * Persisted MatchSet numbers, Rally display ordinals and score ledgers are audit and
 * compatibility data. Product-visible order comes from canonical START capture time;
 * a set boundary belongs to MatchSet.winningRallyId, so inserting an earlier rally never
 * moves the winner or creates duplicate court-side transitions.
 */
export function projectCanonicalMatch(input: {
  sets: readonly CanonicalMatchSetInput[]
  segments: readonly CanonicalMatchSegmentInput[]
  courtSideBoundaries?: readonly CanonicalCourtSideBoundaryInput[]
}): CanonicalMatchProjection {
  // A correction draft replaces the submitted geometry with the same rally ID.
  const segmentByInputId = new Map<string, CanonicalMatchSegmentInput>()
  for (const segment of input.segments) segmentByInputId.set(segment.id, segment)
  const ordered = [...segmentByInputId.values()].sort(compareSegments)
  const orderedIndexById = new Map(ordered.map((segment, index) => [segment.id, index]))
  const winnerByRallyId = new Map<string, CanonicalMatchSetInput>()
  const orphanWinnerSetIds: string[] = []
  const duplicateWinnerRallyIds: string[] = []
  const orphanCourtSideBoundaryIds: string[] = []
  const duplicateCourtSideBoundaryRallyIds: string[] = []
  const courtSideBoundaryByRallyId = new Map<string, CanonicalCourtSideBoundaryInput>()

  for (const boundary of input.courtSideBoundaries ?? []) {
    if (!orderedIndexById.has(boundary.effectiveRallyId)) {
      orphanCourtSideBoundaryIds.push(boundary.id)
      continue
    }
    if (courtSideBoundaryByRallyId.has(boundary.effectiveRallyId)) {
      duplicateCourtSideBoundaryRallyIds.push(boundary.effectiveRallyId)
      continue
    }
    courtSideBoundaryByRallyId.set(boundary.effectiveRallyId, boundary)
  }

  for (const set of [...input.sets].sort((left, right) => left.setNumber - right.setNumber)) {
    if (!set.winningTeamId) continue
    let winningRallyId = set.winningRallyId ?? null
    if (!winningRallyId) {
      winningRallyId =
        ordered.filter(segment => segment.rawSetNumber === set.setNumber).at(-1)?.id ?? null
    }
    if (!winningRallyId || !orderedIndexById.has(winningRallyId)) {
      orphanWinnerSetIds.push(set.id)
      continue
    }
    if (winnerByRallyId.has(winningRallyId)) {
      duplicateWinnerRallyIds.push(winningRallyId)
      continue
    }
    winnerByRallyId.set(winningRallyId, set)
  }

  const segmentById = new Map<string, CanonicalSegmentProjection>()
  const sets: CanonicalSetProjection[] = []
  let setNumber = 1
  let ordinal = 0
  let officialTeamScores = new Map<string, number>()
  let previewTeamScores = new Map<string, number>()
  let currentSet: CanonicalSetProjection = {
    setNumber,
    rallyIds: [],
    winnerSetId: null,
    winningRallyId: null,
    winningTeamId: null,
    leftTeamId: null,
    rightTeamId: null,
    leftScore: 0,
    rightScore: 0,
    previewLeftScore: 0,
    previewRightScore: 0,
  }
  sets.push(currentSet)
  let activeCourtSides: { leftTeamId: string | null; rightTeamId: string | null } | null = null

  ordered.forEach((segment, globalIndex) => {
    const notPlayed =
      (segment.autoScoringBasis === NOT_PLAYED ||
        segment.autoScoringBasis === NOT_PLAYED_BY_HAND) &&
      normalized(segment.scoreResolutionState) !== 'RESOLVED'
    if (!notPlayed) ordinal += 1
    const courtSideBoundary = courtSideBoundaryByRallyId.get(segment.id)
    if (courtSideBoundary) {
      activeCourtSides = {
        leftTeamId: courtSideBoundary.leftTeamId,
        rightTeamId: courtSideBoundary.rightTeamId,
      }
    } else if (activeCourtSides === null) {
      // Legacy rally rows may each carry a different side assignment. Treat only
      // the first rally as the baseline; after that, explicit rally-anchored
      // boundaries are the sole authority allowed to change court sides.
      activeCourtSides = effectiveSides(segment)
    }
    const sides = activeCourtSides
    const scoring = scoringProjection(segment, sides)
    const leftScoreBefore = scoreFor(previewTeamScores, sides.leftTeamId)
    const rightScoreBefore = scoreFor(previewTeamScores, sides.rightTeamId)
    const officialLeftScoreBefore = scoreFor(officialTeamScores, sides.leftTeamId)
    const officialRightScoreBefore = scoreFor(officialTeamScores, sides.rightTeamId)

    if (scoring.scoringTeamId) {
      previewTeamScores.set(
        scoring.scoringTeamId,
        (previewTeamScores.get(scoring.scoringTeamId) ?? 0) + 1,
      )
      if (segment.submitted)
        officialTeamScores.set(
          scoring.scoringTeamId,
          (officialTeamScores.get(scoring.scoringTeamId) ?? 0) + 1,
        )
    }

    const winner = winnerByRallyId.get(segment.id) ?? null
    const projected: CanonicalSegmentProjection = {
      id: segment.id,
      notPlayed,
      setNumber,
      ordinal,
      globalOrdinal: globalIndex + 1,
      leftTeamId: sides.leftTeamId,
      rightTeamId: sides.rightTeamId,
      scoringCourtSide: scoring.scoringCourtSide,
      scoringTeamId: scoring.scoringTeamId,
      scoringBasis: scoring.scoringBasis,
      leftScoreBefore,
      rightScoreBefore,
      leftScoreAfter: scoreFor(previewTeamScores, sides.leftTeamId),
      rightScoreAfter: scoreFor(previewTeamScores, sides.rightTeamId),
      officialLeftScoreBefore,
      officialRightScoreBefore,
      officialLeftScoreAfter: scoreFor(officialTeamScores, sides.leftTeamId),
      officialRightScoreAfter: scoreFor(officialTeamScores, sides.rightTeamId),
      winnerSide:
        scoring.scoringTeamId === sides.leftTeamId
          ? 'left'
          : scoring.scoringTeamId === sides.rightTeamId
            ? 'right'
            : null,
      endsSet: Boolean(winner),
      winnerSetId: winner?.id ?? null,
      winningTeamId: winner?.winningTeamId ?? null,
      missedPointTeamId: null,
    }
    segmentById.set(segment.id, projected)
    // A person who gives this point has seen the film; what was worked out around it is void then.
    const missedSide =
      normalized(segment.scoreResolutionState) === 'RESOLVED' || notPlayed
        ? null
        : missedAfter(segment.autoScoringBasis)
    const missedTeamId =
      missedSide === 'left' ? sides.leftTeamId : missedSide ? sides.rightTeamId : null
    if (missedTeamId) {
      projected.missedPointTeamId = missedTeamId
      for (const scores of [previewTeamScores, ...(segment.submitted ? [officialTeamScores] : [])])
        scores.set(missedTeamId, (scores.get(missedTeamId) ?? 0) + 1)
    }
    currentSet.rallyIds.push(segment.id)
    currentSet.leftTeamId = sides.leftTeamId
    currentSet.rightTeamId = sides.rightTeamId
    currentSet.leftScore = scoreFor(officialTeamScores, sides.leftTeamId)
    currentSet.rightScore = scoreFor(officialTeamScores, sides.rightTeamId)
    currentSet.previewLeftScore = scoreFor(previewTeamScores, sides.leftTeamId)
    currentSet.previewRightScore = scoreFor(previewTeamScores, sides.rightTeamId)

    if (winner) {
      currentSet.winnerSetId = winner.id
      currentSet.winningRallyId = segment.id
      currentSet.winningTeamId = winner.winningTeamId
      setNumber += 1
      ordinal = 0
      officialTeamScores = new Map<string, number>()
      previewTeamScores = new Map<string, number>()
      currentSet = {
        setNumber,
        rallyIds: [],
        winnerSetId: null,
        winningRallyId: null,
        winningTeamId: null,
        leftTeamId: null,
        rightTeamId: null,
        leftScore: 0,
        rightScore: 0,
        previewLeftScore: 0,
        previewRightScore: 0,
      }
      sets.push(currentSet)
    }
  })

  const highestWinnerRawSetNumber = input.sets.reduce(
    (highest, set) => (set.winningTeamId ? Math.max(highest, set.setNumber) : highest),
    0,
  )
  const hasTrailingOpenRawSet = input.sets.some(
    set => !set.winningTeamId && set.setNumber > highestWinnerRawSetNumber,
  )
  if (sets.length > 1 && sets.at(-1)?.rallyIds.length === 0 && !hasTrailingOpenRawSet) sets.pop()

  return {
    orderedSegmentIds: ordered.map(segment => segment.id),
    segmentById,
    sets,
    diagnostics: {
      orphanWinnerSetIds,
      duplicateWinnerRallyIds,
      orphanCourtSideBoundaryIds,
      duplicateCourtSideBoundaryRallyIds,
    },
  }
}

export async function loadCanonicalCourtSideBoundaries(
  database: PrismaClient,
  matchId: string,
): Promise<CanonicalCourtSideBoundaryInput[]> {
  return database.courtSideSwapMarker.findMany({
    where: { matchId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      effectiveRallyId: true,
      leftTeamId: true,
      rightTeamId: true,
    },
  })
}

type SubmittedRally = {
  id: string
  ordinal: number
  createdAt: Date
  scoreResolutionState: string | null
  scoringCourtSide: string | null
  scoringTeamId: string | null
  sideAssignmentReversed: boolean
  sideAssignment: { leftTeamId: string; rightTeamId: string } | null
  set: { setNumber: number }
}
type SubmissionOfRally = {
  scoreResolutionState: string
  scoringCourtSide: string | null
  scoringTeamId: string | null
  autoScoringCourtSide: string | null
  autoScoringBasis: string | null
  leftTeamId: string
  rightTeamId: string
  boundaries: readonly { kind: string; captureTimeUs: bigint }[]
  keyPoints: readonly { markerKind: string; captureTimeUs: bigint }[]
}

/** A submitted rally as the projection reads it; every page has to say the same about it. */
export function submittedSegment(
  rally: SubmittedRally,
  submission: SubmissionOfRally,
): CanonicalMatchSegmentInput {
  const startBoundary = submission.boundaries.find(
    boundary => normalized(boundary.kind) === 'START',
  )
  const legacyStart = submission.keyPoints.find(point => normalized(point.markerKind) === 'SERVICE')
  const startCaptureTimeUs =
    startBoundary?.captureTimeUs ??
    legacyStart?.captureTimeUs ??
    submission.keyPoints.reduce<bigint | null>(
      (earliest, point) =>
        earliest === null || point.captureTimeUs < earliest ? point.captureTimeUs : earliest,
      null,
    )
  return {
    id: rally.id,
    rawSetNumber: rally.set.setNumber,
    rawOrdinal: rally.ordinal,
    startCaptureTimeUs,
    createdAt: rally.createdAt,
    submitted: true,
    scoreResolutionState: rally.scoreResolutionState ?? submission.scoreResolutionState,
    scoringCourtSide: rally.scoringCourtSide ?? submission.scoringCourtSide,
    scoringTeamId: rally.scoringTeamId ?? submission.scoringTeamId,
    autoScoringCourtSide: submission.autoScoringCourtSide,
    autoScoringBasis: submission.autoScoringBasis,
    baseLeftTeamId: rally.sideAssignment?.leftTeamId ?? submission.leftTeamId,
    baseRightTeamId: rally.sideAssignment?.rightTeamId ?? submission.rightTeamId,
    sideAssignmentReversed: rally.sideAssignment ? rally.sideAssignmentReversed : false,
  }
}

export async function loadCanonicalMatchProjection(database: PrismaClient, matchId: string) {
  const [sets, rallies, courtSideBoundaries] = await Promise.all([
    database.matchSet.findMany({
      where: { matchId },
      orderBy: [{ setNumber: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        setNumber: true,
        status: true,
        winningTeamId: true,
        winningRallyId: true,
      },
    }),
    database.rally.findMany({
      where: { matchId, activeSubmissionId: { not: null }, voidedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        ordinal: true,
        createdAt: true,
        scoreResolutionState: true,
        scoringCourtSide: true,
        scoringTeamId: true,
        sideAssignmentReversed: true,
        sideAssignment: { select: { leftTeamId: true, rightTeamId: true } },
        set: { select: { setNumber: true } },
        activeSubmission: {
          select: {
            scoreResolutionState: true,
            scoringCourtSide: true,
            scoringTeamId: true,
            autoScoringCourtSide: true,
            autoScoringBasis: true,
            leftTeamId: true,
            rightTeamId: true,
            boundaries: { select: { kind: true, captureTimeUs: true } },
            keyPoints: { select: { markerKind: true, captureTimeUs: true } },
          },
        },
      },
    }),
    loadCanonicalCourtSideBoundaries(database, matchId),
  ])

  return projectCanonicalMatch({
    sets,
    courtSideBoundaries,
    segments: rallies.flatMap(rally =>
      rally.activeSubmission ? [submittedSegment(rally, rally.activeSubmission)] : [],
    ),
  })
}
