import { randomUUID } from 'node:crypto'
import { db } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import { createYoga } from 'graphql-yoga'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { GraphQLContext } from '../src/graphql/context.js'
import { schema } from '../src/graphql/schema.js'
import { createCoachChangeWatcher } from '../src/realtime/coach-change-watcher.js'
import { isLegacyMatch } from '../src/services/analysis-generation.js'
import { coachReadCache } from '../src/services/coach-read-cache.js'

const id = Object.fromEntries(
  [
    'user',
    'outsider',
    'left',
    'right',
    'player',
    'match',
    'set',
    'assignment',
    'capture',
    'epoch',
    'program',
    'rally',
    'submission',
    'clip',
    'aiJob',
    'run',
    'contact',
  ].map(name => [name, randomUUID()]),
) as Record<string, string>

type Answer = Record<string, any> | null
async function ask(
  field: 'coachMatchState' | 'coachMatchAnalytics',
  args: { profile?: string; knownHash?: string } = {},
  user = id.user,
): Promise<Answer> {
  const yoga = createYoga<object, GraphQLContext>({
    schema,
    context: ({ request }) => ({ request, user: { id: user!, role: UserRole.OPERATOR } }),
    logging: false,
  })
  const response = await yoga.fetch('http://test.invalid/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: `query Q($matchId: ID!, $profile: String, $knownHash: String) {
        ${field}(matchId: $matchId, profile: $profile, knownHash: $knownHash)
      }`,
      variables: { matchId: id.match, ...args },
    }),
  })
  const result = (await response.json()) as { data: Record<string, Answer>; errors?: unknown }
  expect(result.errors).toBeUndefined()
  return result.data[field]!
}

beforeAll(async () => {
  for (const user of [id.user!, id.outsider!])
    await db.user.create({ data: { id: user, displayName: 'Coach', email: `${user}@coach.local` } })
  await db.team.createMany({
    data: [
      { id: id.left!, name: 'Left', shortName: 'L' },
      { id: id.right!, name: 'Right', shortName: 'R' },
    ],
  })
  await db.match.create({
    data: {
      id: id.match!,
      title: 'Coach reads',
      members: { create: { role: 'OPERATOR', userId: id.user! } },
      matchTeams: { create: [{ teamId: id.left! }, { teamId: id.right! }] },
      rosterEntries: {
        create: {
          id: id.player!,
          teamId: id.left!,
          jerseyNumber: '7',
          displayNameSnapshot: 'Seven',
        },
      },
    },
  })
  await db.matchSet.create({
    data: { id: id.set!, matchId: id.match!, setNumber: 1, status: 'LIVE' },
  })
  await db.courtSideAssignment.create({
    data: {
      id: id.assignment!,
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
      sideAssignmentId: id.assignment!,
      ordinal: 1,
      annotationStatus: 'SUBMITTED',
      processingStatus: 'AI_PROCESSING',
    },
  })
  await db.rallySubmission.create({
    data: {
      id: id.submission!,
      rallyId: id.rally!,
      annotationRevision: 1n,
      contentHash: 'a'.repeat(64),
      scoreResolutionState: 'UNKNOWN',
      leftTeamId: id.left!,
      rightTeamId: id.right!,
      sideAssignmentId: id.assignment!,
      clipPolicyVersion: 'v1',
      clipPreRollUs: 0n,
      clipPostRollUs: 0n,
      submittedByUserId: id.user!,
    },
  })
  await db.rally.update({
    data: { activeSubmissionId: id.submission! },
    where: { id: id.rally! },
  })
  await db.clipJob.create({
    data: {
      id: id.clip!,
      submissionId: id.submission!,
      status: 'COMPLETED',
      idempotencyKey: id.clip!,
      canonicalizationProfileVersion: 'v1',
      requestedStartCaptureUs: 0n,
      requestedEndCaptureUs: 1_000_000n,
    },
  })
  await db.aiJob.create({
    data: {
      id: id.aiJob!,
      submissionId: id.submission!,
      clipJobId: id.clip!,
      status: 'COMPLETED',
      idempotencyKey: id.aiJob!,
      requestPayload: {},
      requestPayloadHash: 'c'.repeat(64),
      callbackTokenHash: 'b'.repeat(64),
      callbackTokenExpiresAt: new Date(Date.now() + 60_000),
    },
  })
  await db.analysisRun.create({
    data: {
      id: id.run!,
      aiJobId: id.aiJob!,
      submissionId: id.submission!,
      analysisId: id.run!,
      analysisVersion: '1',
      analysisDataSchemaVersion: '1.0.0',
      inputClipSha256: 'd'.repeat(64),
      producerName: 'test',
      producerBuildId: 'perframe-v2-contact-0.9.0',
      status: 'COMPLETED',
      activatedAt: new Date(),
      tracks: {
        create: [
          { trackId: 1, courtSide: 'LEFT', firstFrame: 0n, lastFrame: 29n },
          { trackId: 2, courtSide: 'RIGHT', firstFrame: 0n, lastFrame: 29n },
        ],
      },
    },
  })
  await db.trackIdentityAssignment.create({
    data: { analysisRunId: id.run!, trackId: 1, rosterEntryId: id.player!, source: 'MANUAL' },
  })
  await db.contactEvent.create({
    data: {
      analysisRunId: id.run!,
      keyPointId: id.contact!,
      sequenceIndex: 0,
      anchorFrameIndex: 10n,
      anchorTimeUs: 333_333n,
      markerKind: 'CONTACT',
      isTerminal: false,
      associationState: 'RESOLVED_SINGLE',
      ballState: 'OBSERVED',
      actors: {
        create: {
          trackId: 1,
          observationFrameIndex: 10n,
          courtX: 0.2,
          courtY: 0.5,
          action: { label: 'spiking' },
        },
      },
    },
  })
}, 60_000)

afterAll(async () => {
  await db.rally
    .update({ data: { activeSubmissionId: null }, where: { id: id.rally! } })
    .catch(() => undefined)
  await db.analysisRun.deleteMany({ where: { id: id.run! } })
  await db.aiJob.deleteMany({ where: { id: id.aiJob! } })
  await db.clipJob.deleteMany({ where: { id: id.clip! } })
  await db.rallySubmission.deleteMany({ where: { id: id.submission! } })
  await db.rally.deleteMany({ where: { matchId: id.match! } })
  await db.match.delete({ where: { id: id.match! } }).catch(() => undefined)
})

describe('coach reads on a real database', () => {
  it('recognises a match analysed with PerFrame on the match list', async () => {
    expect(await isLegacyMatch(db, id.match!)).toBe(false)
  })
  it('gives coach pages the same rally as the full state, without the rest', async () => {
    const full = await ask('coachMatchState')
    const coach = await ask('coachMatchState', { profile: 'coach' })
    expect(full).not.toHaveProperty('content_hash')
    expect(coach!.match.rallies).toHaveLength(1)
    const [left, right] = [full!.match.rallies[0], coach!.match.rallies[0]]
    for (const key of ['id', 'display_ordinal', 'processing_status', 'left_score_after'])
      expect(right[key]).toEqual(left[key])
    expect(right.submission.clip).toEqual(left.submission.clip)
    for (const key of ['id', 'status', 'track_count', 'contact_count'])
      expect(right.submission.analysis[key]).toEqual(left.submission.analysis[key])
    expect(right.submission).not.toHaveProperty('processing')
  })

  it('counts the same in every analytics profile and lists tracks only where asked', async () => {
    const full = await ask('coachMatchAnalytics')
    const tracks = await ask('coachMatchAnalytics', { profile: 'tracks' })
    const summary = await ask('coachMatchAnalytics', { profile: 'summary' })
    expect(full!.action_events).toHaveLength(1)
    expect(full!.tracks).toHaveLength(2)
    expect(tracks!.tracks).toEqual(full!.tracks)
    expect(summary!.tracks).toEqual([])
    for (const answer of [tracks, summary]) {
      expect(answer!.players).toEqual(full!.players)
      expect(answer!.action_events).toEqual(full!.action_events)
      expect(answer!.metrics).toEqual(full!.metrics)
    }
  })

  it('answers "unchanged" until something changes, and never to a stranger', async () => {
    const first = await ask('coachMatchState', { profile: 'coach', knownHash: '' })
    const knownHash = first!.content_hash as string
    expect(await ask('coachMatchState', { profile: 'coach', knownHash })).toEqual({
      unchanged: true,
      content_hash: knownHash,
    })
    expect(await ask('coachMatchState', { profile: 'coach', knownHash }, id.outsider!)).toBeNull()

    await db.match.update({ data: { title: 'Renamed' }, where: { id: id.match! } })
    coachReadCache.invalidate(id.match!)
    const next = await ask('coachMatchState', { profile: 'coach', knownHash })
    expect(next!.match.title).toBe('Renamed')
    expect(next!.content_hash).not.toBe(knownHash)
  })

  it('reports a rally that the worker finished', async () => {
    const publish = vi.fn()
    const onError = vi.fn()
    const watcher = createCoachChangeWatcher({
      database: db,
      hasAudience: () => true,
      onError,
      publish,
    })
    await watcher.check()
    await watcher.check()
    expect(publish).not.toHaveBeenCalledWith(id.match)
    await db.rally.update({ data: { processingStatus: 'COMPLETED' }, where: { id: id.rally! } })
    await watcher.check()
    expect(publish).toHaveBeenCalledWith(id.match)
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('shared reception scouting', () => {
  type Editor = GraphQLContext['user']
  const editor: Editor = { id: id.user!, role: UserRole.COACH }
  const reader: Editor = { ...editor, role: UserRole.VIEWER }
  const outsider: Editor = { id: id.outsider!, role: UserRole.OPERATOR }
  const query = 'query($matchId:ID!){ scoutingNotes(matchId:$matchId) }'
  const mutation = `mutation($matchId:ID!,$rallyId:ID!,$teamId:ID!,$expectedVersion:Int!,$note:JSON!){
    saveScoutingNote(matchId:$matchId,rallyId:$rallyId,teamId:$teamId,expectedVersion:$expectedVersion,note:$note)
  }`
  async function request(user: Editor, operation: string, variables: Record<string, unknown> = {}) {
    const yoga = createYoga<object, GraphQLContext>({
      schema,
      context: ({ request }) => ({ request, user }),
      maskedErrors: false,
      logging: false,
    })
    const response = await yoga.fetch('http://test.invalid/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: operation, variables: { matchId: id.match, ...variables } }),
    })
    return (await response.json()) as {
      data?: { scoutingNotes?: { canEdit: boolean; items: unknown[] }; saveScoutingNote?: unknown }
      errors?: { extensions: { code: string } }[]
    }
  }
  const save = (
    user: Editor,
    expectedVersion: number,
    note: unknown,
    teamId = id.left,
    rallyId = id.rally,
  ) => request(user, mutation, { rallyId, teamId, expectedVersion, note })

  it('checks login, match access, both roles, the roster and the rally before writing', async () => {
    expect((await request(null, query)).errors?.[0]?.extensions.code).toBe('UNAUTHENTICATED')
    expect((await request(outsider, query)).errors?.[0]?.extensions.code).toBe('NOT_FOUND')
    expect((await save(outsider, 0, {})).errors?.[0]?.extensions.code).toBe('NOT_FOUND')
    expect((await request(reader, query)).data?.scoutingNotes?.canEdit).toBe(false)
    expect((await save(reader, 0, {})).errors?.[0]?.extensions.code).toBe('FORBIDDEN')
    expect((await save(editor, 0, {}, randomUUID())).errors?.[0]?.extensions.code).toBe('NOT_FOUND')
    expect((await save(editor, 0, {}, id.left, randomUUID())).errors?.[0]?.extensions.code).toBe(
      'NOT_FOUND',
    )
    expect(
      (await save(editor, 0, { receiverId: id.player }, id.right)).errors?.[0]?.extensions.code,
    ).toBe('BAD_USER_INPUT')
    expect(
      (await save(editor, 0, { lineup: [null, null, null, null, null, randomUUID()] })).errors?.[0]
        ?.extensions.code,
    ).toBe('BAD_USER_INPUT')
    expect((await save(editor, -1, {})).errors?.[0]?.extensions.code).toBe('BAD_USER_INPUT')
    await db.matchMember.create({
      data: { userId: id.outsider!, matchId: id.match!, role: 'VIEWER' },
    })
    try {
      expect((await request(outsider, query)).data?.scoutingNotes?.canEdit).toBe(false)
      expect((await save(outsider, 0, {})).errors?.[0]?.extensions.code).toBe('FORBIDDEN')
    } finally {
      await db.matchMember.deleteMany({ where: { userId: id.outsider!, matchId: id.match! } })
    }
    expect(
      (await request({ ...outsider, role: UserRole.ADMIN }, query)).data?.scoutingNotes?.canEdit,
    ).toBe(true)
  })

  it('keeps one receiver team, rejects stale writes and preserves the version after a clear', async () => {
    const note = {
      teamId: id.left,
      hasReception: true,
      receiverId: id.player,
      quality: null,
      organization: 'repair',
      hasSet: true,
      targetId: id.player,
      hasAttack: false,
    }
    const first = await save(editor, 0, note)
    expect(first.errors).toBeUndefined()
    expect(first.data?.saveScoutingNote).toEqual({
      matchId: id.match,
      rallyId: id.rally,
      teamId: id.left,
      version: 1,
      note,
      updatedAt: expect.any(String),
    })
    expect((await request(reader, query)).data?.scoutingNotes).toEqual({
      canEdit: false,
      items: [first.data?.saveScoutingNote],
    })
    expect((await save(editor, 0, {}, id.right)).errors?.[0]?.extensions.code).toBe('CONFLICT')
    const second = await save(editor, 1, { hasReception: false }, id.right)
    expect(second.data?.saveScoutingNote).toMatchObject({
      teamId: id.right,
      version: 2,
      note: { hasReception: false },
    })
    expect((await save(editor, 1, note)).errors?.[0]?.extensions.code).toBe('CONFLICT')
    expect((await request(editor, query)).data?.scoutingNotes).toEqual({
      canEdit: true,
      items: [second.data?.saveScoutingNote],
    })
    const cleared = await save(editor, 2, {}, id.right)
    expect(cleared.data?.saveScoutingNote).toMatchObject({ version: 3, note: {} })
    expect((await save(editor, 0, note)).errors?.[0]?.extensions.code).toBe('CONFLICT')
    expect((await request(editor, query)).data?.scoutingNotes?.items).toEqual([
      cleared.data?.saveScoutingNote,
    ])

    const race = await Promise.all([
      save(editor, 3, { quality: 'A' }),
      save(editor, 3, { quality: 'B' }),
    ])
    const accepted = race.filter(reply => reply.data?.saveScoutingNote)
    expect(accepted).toHaveLength(1)
    expect(accepted[0]?.data?.saveScoutingNote).toMatchObject({ version: 4 })
    expect(race.find(reply => reply.errors)?.errors?.[0]?.extensions.code).toBe('CONFLICT')
    expect((await request(reader, query)).data?.scoutingNotes?.items).toEqual([
      accepted[0]?.data?.saveScoutingNote,
    ])
  })
})
