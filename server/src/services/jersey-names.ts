import type { PrismaClient } from '@volleyball-monitoring/db'
import { IdentitySource, JobStatus } from '@volleyball-monitoring/db/client'
import { loadCanonicalMatchProjection } from './canonical-match-projection.js'
import { takeWanted } from './names-wanted.js'
import { BY_ORDER, nameServers } from './serve-names.js'

/** Analyses finished longer ago keep the names they have. */
const LOOK_BACK_MS = 24 * 60 * 60_000
const READ_PER_ROUND = 6
const MAXIMUM_ANALYSIS_BYTES = 128 * 1024 * 1024

export interface JerseyNumber {
  trackId: number
  number: string
  score: number
}

/** The certain shirt numbers the engine left in its own part of an analysis. */
export function readJerseyNumbers(domain: unknown): JerseyNumber[] {
  const rows = (domain as { extensions?: { jersey_numbers?: unknown } } | null)?.extensions
    ?.jersey_numbers
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: Record<string, unknown> | null) =>
    row && Number.isInteger(row.track_id) && Number.isInteger(row.number)
      ? [
          {
            trackId: Number(row.track_id),
            number: String(row.number),
            score: Number(row.score) || 0,
          },
        ]
      : [],
  )
}

interface NamedTrack {
  trackId: number
  teamId: string | null
  first: bigint
  last: bigint
}

/** `07` and `7` are the same shirt. */
const shirt = (number: string) => number.trim().replace(/^0+(?=\d)/, '')

/**
 * Who wears the numbers. Nobody is at two places at once, so of two tracks seen together with the
 * same number only the clearer one gets the name; what a person said counts first.
 */
export function namesFromNumbers(
  numbers: readonly JerseyNumber[],
  tracks: readonly NamedTrack[],
  roster: readonly { id: string; teamId: string; jerseyNumber: string }[],
  settled: ReadonlyMap<number, string | null>,
) {
  const byId = new Map(tracks.map(track => [track.trackId, track]))
  const taken = new Map<string, NamedTrack[]>()
  const take = (rosterId: string, track: NamedTrack) =>
    taken.set(rosterId, [...(taken.get(rosterId) ?? []), track])
  for (const [trackId, rosterId] of settled) {
    const track = byId.get(trackId)
    if (rosterId && track) take(rosterId, track)
  }
  const names = new Map<number, string>()
  for (const item of [...numbers].sort((a, b) => b.score - a.score)) {
    const track = byId.get(item.trackId)
    if (!track?.teamId || settled.has(item.trackId)) continue
    const player = roster.find(
      entry => entry.teamId === track.teamId && shirt(entry.jerseyNumber) === shirt(item.number),
    )
    if (!player) continue
    const together = taken
      .get(player.id)
      ?.some(other => other.first <= track.last && track.first <= other.last)
    if (together) continue
    names.set(item.trackId, player.id)
    take(player.id, track)
  }
  return names
}

/**
 * A number that is missing in the roster belongs to the player a person has given it to, so the
 * same shirt is known in every other rally.
 */
export function numbersFromPeople(
  said: readonly { teamId: string | null; number: string; rosterEntryId: string }[],
  roster: readonly { id: string; teamId: string; jerseyNumber: string }[],
) {
  const found = new Map<string, Set<string>>()
  for (const { teamId, number, rosterEntryId } of said) {
    const listed = roster.some(
      entry => entry.teamId === teamId && shirt(entry.jerseyNumber) === shirt(number),
    )
    const own = roster.some(entry => entry.id === rosterEntryId && entry.teamId === teamId)
    if (!teamId || listed || !own) continue
    const key = `${teamId}:${shirt(number)}`
    found.set(key, (found.get(key) ?? new Set()).add(rosterEntryId))
  }
  return [...found].flatMap(([key, players]) => {
    const [teamId, jerseyNumber] = key.split(':') as [string, string]
    return players.size === 1 ? [{ id: [...players][0]!, teamId, jerseyNumber }] : []
  })
}

export interface JerseyNameMemory {
  /** What was read of each analysis; it never changes. */
  numbers: Map<string, JerseyNumber[]>
  /** Too large to be read; its names stay as they are. */
  unreadable: Set<string>
  /** The players and sides the names of a match were last made with. */
  matches: Map<string, string>
  /** Numbers that only people know, by match. */
  people: Map<string, ReturnType<typeof numbersFromPeople>>
}
export const newJerseyNameMemory = (): JerseyNameMemory => ({
  numbers: new Map(),
  unreadable: new Set(),
  matches: new Map(),
  people: new Map(),
})

const runSelect = {
  id: true,
  rawAnalysisDataAsset: { select: { bucket: true, objectKey: true, byteLength: true } },
} as const

/** Names players whose shirt number was read. Returns the matches that changed. */
export async function nameByNumbers(
  deps: {
    database: PrismaClient
    readAnalysisDomain(asset: { bucket: string; objectKey: string }): Promise<unknown>
    onError(error: unknown, matchId: string | null): void
  },
  memory: JerseyNameMemory,
): Promise<string[]> {
  const { database } = deps
  const wanted = takeWanted()
  const rallies = await database.rally.findMany({
    where: {
      voidedAt: null,
      match: { deletionRequestedAt: null },
      activeSubmission: {
        is: {
          OR: [
            { rally: { matchId: { in: wanted.inReach } } },
            {
              analysisRuns: {
                some: {
                  status: JobStatus.COMPLETED,
                  createdAt: { gte: new Date(Date.now() - LOOK_BACK_MS) },
                },
              },
            },
            { analysisSourceRun: { createdAt: { gte: new Date(Date.now() - LOOK_BACK_MS) } } },
          ],
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      matchId: true,
      activeSubmission: {
        select: {
          analysisRuns: {
            where: { status: JobStatus.COMPLETED },
            orderBy: { activatedAt: 'desc' },
            take: 1,
            select: runSelect,
          },
          analysisSourceRun: { select: runSelect },
        },
      },
    },
  })
  const matches = new Map<string, Array<{ rallyId: string; runId: string }>>()
  const fresh = new Set<string>()
  let read = 0
  for (const rally of rallies) {
    const run = rally.activeSubmission!.analysisRuns[0] ?? rally.activeSubmission!.analysisSourceRun
    if (!run) continue
    const asset = run.rawAnalysisDataAsset
    if (asset && Number(asset.byteLength ?? 0) > MAXIMUM_ANALYSIS_BYTES)
      memory.unreadable.add(run.id)
    if (
      !memory.numbers.has(run.id) &&
      !memory.unreadable.has(run.id) &&
      asset &&
      read < READ_PER_ROUND
    ) {
      read += 1
      try {
        memory.numbers.set(run.id, readJerseyNumbers(await deps.readAnalysisDomain(asset)))
        fresh.add(run.id)
      } catch (error) {
        deps.onError(error, rally.matchId)
      }
    }
    if (memory.numbers.get(run.id)?.length || wanted.fresh.has(rally.matchId))
      matches.set(rally.matchId, [
        ...(matches.get(rally.matchId) ?? []),
        { rallyId: rally.id, runId: run.id },
      ])
  }

  const changed: string[] = []
  for (const [matchId, runs] of matches) {
    const [roster, markers] = await Promise.all([
      database.matchRosterEntry.findMany({
        where: { active: true, matchId },
        orderBy: { id: 'asc' },
        select: { id: true, teamId: true, jerseyNumber: true },
      }),
      database.courtSideSwapMarker.findMany({
        where: { matchId },
        orderBy: { effectiveRallyId: 'asc' },
        select: { effectiveRallyId: true, leftTeamId: true },
      }),
    ])
    const signature = JSON.stringify([roster, markers])
    const all = memory.matches.get(matchId) !== signature || wanted.fresh.has(matchId)
    const work = all ? runs : runs.filter(run => fresh.has(run.runId))
    if (!work.length) continue
    try {
      const projection = await loadCanonicalMatchProjection(database, matchId)
      let written = false
      const people = all
        ? numbersFromPeople(await numbersSaid(database, runs, memory, projection), roster)
        : (memory.people.get(matchId) ?? [])
      memory.people.set(matchId, people)
      for (const { rallyId, runId } of work)
        if (
          // What has not been read yet says nothing against the names that are there.
          memory.numbers.has(runId) &&
          (await nameRun(database, {
            runId,
            numbers: memory.numbers.get(runId)!,
            roster: [...roster, ...people],
            sides: projection.segmentById.get(rallyId) ?? null,
          }))
        )
          written = true
      if (await nameServers(database, matchId)) written = true
      memory.matches.set(matchId, signature)
      if (written) changed.push(matchId)
    } catch (error) {
      deps.onError(error, matchId)
    }
  }
  return changed
}

/** The numbers read on the shirts of those whom a person has named. */
async function numbersSaid(
  database: PrismaClient,
  runs: readonly { rallyId: string; runId: string }[],
  memory: JerseyNameMemory,
  projection: Awaited<ReturnType<typeof loadCanonicalMatchProjection>>,
) {
  const rows = await database.trackIdentityAssignment.findMany({
    where: {
      analysisRunId: { in: runs.map(run => run.runId) },
      source: IdentitySource.MANUAL,
    },
    select: {
      analysisRunId: true,
      trackId: true,
      rosterEntryId: true,
      track: { select: { courtSide: true } },
    },
  })
  return rows.flatMap(row => {
    const read = memory.numbers
      .get(row.analysisRunId)
      ?.find(number => number.trackId === row.trackId)
    const rally = runs.find(run => run.runId === row.analysisRunId)!.rallyId
    const sides = projection.segmentById.get(rally)
    const teamId =
      row.track.courtSide === 'LEFT'
        ? sides?.leftTeamId
        : row.track.courtSide === 'RIGHT'
          ? sides?.rightTeamId
          : null
    return read
      ? [{ teamId: teamId ?? null, number: read.number, rosterEntryId: row.rosterEntryId }]
      : []
  })
}

async function nameRun(
  database: PrismaClient,
  input: {
    runId: string
    numbers: readonly JerseyNumber[]
    roster: readonly { id: string; teamId: string; jerseyNumber: string }[]
    sides: { leftTeamId: string | null; rightTeamId: string | null } | null
  },
) {
  return database.$transaction(async tx => {
    // Naming by hand takes the same row, so nothing slips in between.
    await tx.$queryRaw`SELECT id FROM "AnalysisRun" WHERE id = ${input.runId}::uuid FOR UPDATE`
    const [tracks, assigned, corrected] = await Promise.all([
      tx.analysisTrack.findMany({
        where: { analysisRunId: input.runId },
        select: { trackId: true, courtSide: true, firstFrame: true, lastFrame: true },
      }),
      tx.trackIdentityAssignment.findMany({ where: { analysisRunId: input.runId } }),
      // Also a name somebody removed on purpose.
      tx.reidIdentityCorrection.findMany({
        where: { analysisRunId: input.runId },
        select: { tracklet: { select: { canonicalTrackId: true } } },
      }),
    ])
    const settled = new Map<number, string | null>(
      corrected.map(row => [row.tracklet.canonicalTrackId, null]),
    )
    for (const row of assigned)
      if (row.source === IdentitySource.MANUAL) settled.set(row.trackId, row.rosterEntryId)
    const names = namesFromNumbers(
      input.numbers,
      tracks.map(track => ({
        trackId: track.trackId,
        first: BigInt(track.firstFrame),
        last: BigInt(track.lastFrame),
        teamId:
          track.courtSide === 'LEFT'
            ? (input.sides?.leftTeamId ?? null)
            : track.courtSide === 'RIGHT'
              ? (input.sides?.rightTeamId ?? null)
              : null,
      })),
      input.roster,
      settled,
    )
    // A name from the order of serve gives way to a number that was read on the same shirt.
    const automatic = assigned.filter(
      row =>
        row.source !== IdentitySource.MANUAL &&
        (row.confidence !== BY_ORDER || names.has(row.trackId)),
    )
    const stale = automatic.filter(
      row => names.get(row.trackId) !== row.rosterEntryId || row.confidence === BY_ORDER,
    )
    const known = new Set(automatic.filter(row => !stale.includes(row)).map(row => row.trackId))
    const missing = [...names].filter(([trackId]) => !known.has(trackId))
    if (stale.length)
      await tx.trackIdentityAssignment.deleteMany({
        where: { id: { in: stale.map(row => row.id) } },
      })
    if (missing.length)
      await tx.trackIdentityAssignment.createMany({
        data: missing.map(([trackId, rosterEntryId]) => ({
          analysisRunId: input.runId,
          trackId,
          rosterEntryId,
          source: IdentitySource.AI,
        })),
      })
    return stale.length + missing.length > 0
  })
}
