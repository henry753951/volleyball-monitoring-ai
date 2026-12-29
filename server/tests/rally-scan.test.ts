import { UserRole } from '@volleyball-monitoring/db/client'
import { describe, expect, it, vi } from 'vitest'
import {
  acceptRallyProposals,
  overlaps,
  planFollow,
  planRallyScanChunks,
  proposalUuid,
} from '../src/services/rally-scan.js'

const PROPOSAL = '10000000-0000-4000-8000-000000000001'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const minute = (index: number) => ({
  id: String(index),
  captureStartUs: BigInt(index) * 60_000_000n,
  captureEndUs: BigInt(index + 1) * 60_000_000n,
})

describe('planRallyScanChunks', () => {
  it('tiles the program once and adds context on both sides', () => {
    const chunks = planRallyScanChunks(Array.from({ length: 12 }, (_, index) => minute(index)))
    expect(chunks.map(c => [c.coreStartUs, c.coreEndUs])).toEqual([
      [0n, 300_000_000n],
      [300_000_000n, 600_000_000n],
      [600_000_000n, 720_000_000n],
    ])
    expect(chunks[1]!.segments.map(s => s.id)).toEqual(['4', '5', '6', '7', '8', '9', '10'])
  })
  it('skips ranges that have no media', () => {
    const chunks = planRallyScanChunks([minute(0), minute(20)])
    expect(chunks.map(c => c.coreStartUs)).toEqual([0n, 1_200_000_000n])
  })
  it('returns nothing without media', () => expect(planRallyScanChunks([])).toEqual([]))
})

it('derives stable identifiers so accepting twice cannot create two rallies', () => {
  expect(proposalUuid(PROPOSAL, 'rally')).toMatch(UUID)
  expect(proposalUuid(PROPOSAL, 'rally')).toBe(proposalUuid(PROPOSAL, 'rally'))
  expect(proposalUuid(PROPOSAL, 'rally')).not.toBe(proposalUuid(PROPOSAL, 'start'))
})

it('treats touching spans as separate rallies', () => {
  expect(overlaps({ startUs: 0n, endUs: 5n }, { startUs: 5n, endUs: 9n })).toBe(false)
  expect(overlaps({ startUs: 0n, endUs: 6n }, { startUs: 5n, endUs: 9n })).toBe(true)
})

describe('acceptRallyProposals', () => {
  const identity = {
    userId: '30000000-0000-4000-8000-000000000001',
    deviceSessionId: '30000000-0000-4000-8000-000000000002',
    role: UserRole.ANNOTATOR,
  }
  const setup = (responses: unknown[]) => {
    const database = {
      match: { findFirst: vi.fn().mockResolvedValue({ id: 'match' }) },
      rally: { findFirst: vi.fn().mockResolvedValue(null) },
      rallyProposal: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: PROPOSAL,
            status: 'PENDING',
            startUs: 10_000_000n,
            endUs: 22_000_000n,
            scanRun: { matchId: 'match', dvrProgram: { captureSessionId: 'capture' } },
          },
        ]),
        update: vi.fn(),
      },
    }
    const apply = vi.fn()
    for (const response of responses) apply.mockResolvedValueOnce(response)
    const createPlaybackWindow = vi.fn(async (_capture: string, us: bigint) => ({
      playback_window_id: `window-${us}`,
      mapping_version: 1,
      target_player_media_time_us: us.toString(),
    }))
    return { apply, createPlaybackWindow, database }
  }
  const run = (s: ReturnType<typeof setup>) =>
    acceptRallyProposals(
      s.database as never,
      { annotation: { apply: s.apply }, createPlaybackWindow: s.createPlaybackWindow as never },
      identity,
      [PROPOSAL],
    )

  it('replays START then END and never submits', async () => {
    const s = setup([
      { type: 'command_ack', result_revision: '1' },
      { type: 'command_ack', result_revision: '2' },
    ])
    expect(await run(s)).toMatchObject([
      { accepted: true, rally_id: proposalUuid(PROPOSAL, 'rally') },
    ])
    expect(s.apply.mock.calls.map(([c]) => [c.kind, c.base_revision])).toEqual([
      ['START_RALLY', '0'],
      ['END_RALLY', '1'],
    ])
    expect(s.database.rallyProposal.update).toHaveBeenCalledOnce()
  })
  it('keeps the proposal pending when the service rejects the start', async () => {
    const s = setup([{ type: 'command_rejected', code: 'RANGE_OVERLAP', message: '重疊' }])
    expect(await run(s)).toMatchObject([{ accepted: false, message: '重疊' }])
    expect(s.database.rallyProposal.update).not.toHaveBeenCalled()
  })
  it('voids the half-open rally when the end is rejected', async () => {
    const s = setup([
      { type: 'command_ack', result_revision: '1' },
      { type: 'command_rejected', code: 'X', message: null },
      { type: 'command_ack', result_revision: '2' },
    ])
    expect(await run(s)).toMatchObject([{ accepted: false, message: 'X' }])
    expect(s.apply.mock.calls.at(-1)![0]).toMatchObject({ kind: 'VOID_RALLY', base_revision: '1' })
  })
  it('refuses a user without annotation rights', async () => {
    const s = setup([])
    s.database.match.findFirst.mockResolvedValue(null)
    await expect(run(s)).rejects.toThrow()
    expect(s.apply).not.toHaveBeenCalled()
  })
})

describe('planFollow', () => {
  const now = 1_000_000_000
  const piece = (index: number, readyAt = now) => ({
    id: String(index),
    captureStartUs: BigInt(index) * 15_000_000n,
    captureEndUs: BigInt(index + 1) * 15_000_000n,
    readyAt: new Date(readyAt),
  })
  const pieces = (count: number) => Array.from({ length: count }, (_, index) => piece(index))

  it('looks from the first undecided moment, with context, to the end of the media', () => {
    const plan = planFollow(
      pieces(10),
      { cursorUs: 100_000_000n, seenUs: 135_000_000n, ended: false },
      now,
    )!
    expect([plan.coreStartUs, plan.coreEndUs]).toEqual([100_000_000n, 150_000_000n])
    expect(plan.segments[0]!.id).toBe('3')
    expect([plan.closed, plan.final]).toEqual([false, false])
  })
  it('does nothing until something arrives, and closes once when the capture ends', () => {
    const state = { cursorUs: 100_000_000n, seenUs: 150_000_000n }
    expect(planFollow(pieces(10), { ...state, ended: false }, now)).toBeNull()
    expect(planFollow(pieces(10), { ...state, ended: true }, now)?.final).toBe(true)
  })
  it('waits for a missing piece, but not forever', () => {
    const holed = pieces(10).filter(item => item.id !== '4')
    const state = { cursorUs: 0n, seenUs: -1n, ended: false }
    expect(planFollow(holed, state, now)?.coreEndUs).toBe(60_000_000n)
    expect(planFollow(holed, state, now + 300_000)?.coreEndUs).toBe(150_000_000n)
  })
  it('takes a long upload in bounded steps and never sticks in an endless rally', () => {
    const state = { cursorUs: 0n, ended: true }
    const first = planFollow(pieces(60), { ...state, seenUs: -1n }, now)!
    expect([first.coreEndUs, first.closed, first.final]).toEqual([300_000_000n, true, false])
    const stuck = planFollow(pieces(60), { ...state, seenUs: 295_000_000n }, now)!
    expect(stuck.closed).toBe(true)
  })
})
