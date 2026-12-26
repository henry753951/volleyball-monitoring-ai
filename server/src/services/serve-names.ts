import type { PrismaClient } from '@volleyball-monitoring/db'
import { IdentitySource, JobStatus } from '@volleyball-monitoring/db/client'
import { serversByOrder } from '../domain/serve-order.js'
import { loadCanonicalMatchProjection } from './canonical-match-projection.js'
import { readHitKinds } from './hit-kinds.js'

/** Marks a name that follows from the order of serve, so that it can be taken back alone. */
export const BY_ORDER = 0.7

const runSelect = {
  id: true,
  tracks: {
    select: {
      trackId: true,
      courtSide: true,
      firstFrame: true,
      lastFrame: true,
      identityAssignments: {
        select: { id: true, trackId: true, rosterEntryId: true, source: true, confidence: true },
      },
    },
  },
  contactEvents: {
    orderBy: { sequenceIndex: 'asc' },
    take: 3,
    select: {
      keyPointId: true,
      actors: {
        orderBy: { associationConfidence: { sort: 'desc', nulls: 'last' } },
        take: 1,
        select: { trackId: true, action: true },
      },
    },
  },
  contactEdits: { where: { deleted: true }, select: { contactId: true } },
  contactActorCorrections: { select: { keyPointId: true, trackId: true } },
} as const

/**
 * Names the servers of a match by the order in which they serve. Returns whether a name changed.
 * What a person said is never touched, nor a name that was read from a shirt.
 */
export async function nameServers(database: PrismaClient, matchId: string): Promise<boolean> {
  const [rallies, projection] = await Promise.all([
    database.rally.findMany({
      where: { matchId, voidedAt: null, activeSubmissionId: { not: null } },
      select: {
        id: true,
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
    }),
    loadCanonicalMatchProjection(database, matchId),
  ])
  const found = rallies.flatMap(rally => {
    const place = projection.segmentById.get(rally.id)
    const run = rally.activeSubmission!.analysisRuns[0] ?? rally.activeSubmission!.analysisSourceRun
    return place && run && !place.notPlayed ? [{ place, run }] : []
  })
  found.sort(
    (left, right) =>
      left.place.setNumber - right.place.setNumber || left.place.ordinal - right.place.ordinal,
  )
  const kinds = await readHitKinds(
    database,
    found.map(item => item.run.id),
  )
  const serves = found.map(({ place, run }) => {
    const removed = new Set(run.contactEdits.map(edit => edit.contactId))
    const first = run.contactEvents.find(event => !removed.has(event.keyPointId))
    const corrected = run.contactActorCorrections.find(
      item => item.keyPointId === first?.keyPointId,
    )
    const trackId = corrected ? corrected.trackId : (first?.actors[0]?.trackId ?? null)
    const action = first?.actors[0]?.action as { label?: unknown } | string | null | undefined
    const label = String((typeof action === 'object' ? action?.label : action) ?? '').toLowerCase()
    const said = first && kinds.get(run.id)?.get(first.keyPointId)
    const track = run.tracks.find(item => item.trackId === trackId)
    const teamId =
      (said ? said === 'serve' : label === 'serving') && track
        ? track.courtSide === 'LEFT'
          ? place.leftTeamId
          : track.courtSide === 'RIGHT'
            ? place.rightTeamId
            : null
        : null
    const name = track?.identityAssignments.find(item => item.confidence !== BY_ORDER)
    return {
      run,
      track,
      setNumber: place.setNumber,
      teamId,
      playerId: teamId && name ? name.rosterEntryId : null,
      byHand: name?.source === IdentitySource.MANUAL,
    }
  })
  const names = serversByOrder(serves)
  let changed = false
  for (const [at, { run, track }] of serves.entries()) {
    const player = names.get(at) ?? null
    const assigned = run.tracks.flatMap(item => item.identityAssignments)
    const old = assigned.filter(
      item => item.confidence === BY_ORDER && item.source !== IdentitySource.MANUAL,
    )
    if (old.length === (player ? 1 : 0) && old.every(item => item.rosterEntryId === player))
      if (!player || old[0]!.trackId === track?.trackId) continue
    // Nobody is in two places at once.
    const elsewhere =
      player &&
      track &&
      assigned.some(item => {
        const other = run.tracks.find(candidate => candidate.trackId === item.trackId)
        return (
          item.rosterEntryId === player &&
          item.confidence !== BY_ORDER &&
          other &&
          other.firstFrame <= track.lastFrame &&
          track.firstFrame <= other.lastFrame
        )
      })
    const next = player && track && !elsewhere ? player : null
    if (!old.length && !next) continue
    await database.$transaction([
      database.trackIdentityAssignment.deleteMany({ where: { id: { in: old.map(o => o.id) } } }),
      ...(next
        ? [
            database.trackIdentityAssignment.createMany({
              data: [
                {
                  analysisRunId: run.id,
                  trackId: track!.trackId,
                  rosterEntryId: next,
                  source: IdentitySource.AI,
                  confidence: BY_ORDER,
                },
              ],
              skipDuplicates: true,
            }),
          ]
        : []),
    ])
    changed = true
  }
  return changed
}
