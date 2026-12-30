import type { PrismaClient } from '@volleyball-monitoring/db'
import { UserRole } from '@volleyball-monitoring/db/client'
import { describe, expect, it, vi } from 'vitest'
import {
  courtAt,
  parseCourtLines,
  parseCourtMatrix,
  rerunCourtLines,
  setCourtLines,
  withLock,
} from '../src/services/court-lines.js'
import { providerRequestSha256 } from '../src/services/provider-jobs.js'

const [match, one, two] = [1, 2, 3].map(n => `00000000-0000-4000-8000-00000000000${n}`) as [
  string,
  string,
  string,
]
const court = [0.035, -0.02, 0.2, 0, 0.03, 0.4, 0, -0.03, 1]
const other = court.map((item, index) => (index === 2 ? 0.25 : item))

describe('the court of a match', () => {
  it('takes only a whole court that is not mirrored', () => {
    expect(parseCourtMatrix(court)).toEqual(court)
    expect(parseCourtMatrix(court.slice(1))).toBeNull()
    expect(parseCourtMatrix([...court.slice(0, 8), Number.NaN])).toBeNull()
    // Upside down, and behind the camera.
    expect(parseCourtMatrix([0.035, -0.02, 0.2, 0, -0.03, 0.9, 0, 0, 1])).toBeNull()
    expect(parseCourtMatrix([0.035, -0.02, 0.2, 0, 0.03, 0.4, 0, -0.2, 1])).toBeNull()
  })

  it('leaves the court to the model until it is locked, and keeps the lock to go back to', () => {
    expect(parseCourtLines(null)).toEqual({ mode: 'auto', locks: [], seen: [] })
    expect(parseCourtLines({ mode: 'locked', locks: [] }).mode).toBe('auto')
    const locked = withLock({ mode: 'auto', locks: [], seen: [] }, court, null)
    expect(courtAt(locked, one, 5n)).toEqual(court)
    expect(courtAt({ ...locked, mode: 'auto' }, one, 5n)).toBeNull()
  })

  it('changes only what comes after the moment the camera moved', () => {
    const first = withLock({ mode: 'auto', locks: [], seen: [] }, court, null)
    const moved = withLock(first, other, { captureSessionId: one, fromUs: '100' })
    expect(courtAt(moved, one, 99n)).toEqual(court)
    expect(courtAt(moved, one, 100n)).toEqual(other)
    expect(courtAt(moved, two, 500n)).toEqual(court)
    const again = withLock(moved, court, { captureSessionId: one, fromUs: '50' })
    expect(again.locks).toHaveLength(2)
    expect(withLock(moved, court, null).locks).toHaveLength(1)
  })

  it('stores a checked court, and only for somebody who may mark', async () => {
    const executed = vi.fn().mockResolvedValue(1)
    const client = {
      match: { findFirst: vi.fn().mockResolvedValue({ id: match }) },
      $executeRaw: executed,
      $queryRaw: vi.fn().mockResolvedValue([]),
    } as unknown as PrismaClient
    const actor = { id: two, role: UserRole.OPERATOR }
    await setCourtLines(client, actor, { matchId: match, mode: 'locked', courtToImage: court })
    expect(JSON.parse(String(executed.mock.calls[0]?.[1]))).toMatchObject({ mode: 'locked' })
    await expect(
      setCourtLines(client, actor, { matchId: match, mode: 'locked', courtToImage: [1] }),
    ).rejects.toThrow('這不是一個球場')
    await expect(setCourtLines(client, actor, { matchId: match, mode: 'locked' })).rejects.toThrow(
      '還沒有球場線',
    )
    await expect(
      setCourtLines(client, { ...actor, role: UserRole.VIEWER }, { matchId: match, mode: 'auto' }),
    ).rejects.toThrow('Insufficient role')
  })

  it('gives a rally that still waits the new court, and analyses only the others again', async () => {
    const lines = withLock({ mode: 'auto', locks: [], seen: [] }, court, null)
    const row = (id: string, state: object) => ({
      id,
      captureSessionId: one,
      startUs: 5n,
      court: other,
      working: false,
      waiting: false,
      jobId: `job-${id}`,
      ...state,
    })
    const rows = [
      row('done', {}),
      row('waits', { working: true, waiting: true }),
      row('runs', { working: true }),
    ]
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const request = { match_id: match, court: { court_to_image: other } }
    const client = {
      match: { findFirst: vi.fn().mockResolvedValue({ id: match }) },
      $queryRaw: vi.fn(async (sql: TemplateStringsArray) =>
        sql.join('').includes('"Rally"') ? rows : [{ courtLines: lines }],
      ),
      providerJob: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: 'job-waits', requestPayload: request, requestPayloadHash: 'old' },
          ]),
        updateMany,
      },
    } as unknown as PrismaClient
    const retry = vi.fn().mockResolvedValue(null)
    const actor = { id: two, role: UserRole.OPERATOR }
    const result = await rerunCourtLines(client, actor, match, retry)
    expect(retry.mock.calls).toEqual([['done']])
    const renewed = { match_id: match, court: { court_to_image: court } }
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({
        id: 'job-waits',
        status: 'QUEUED',
        requestPayloadHash: 'old',
      }),
      data: { requestPayload: renewed, requestPayloadHash: providerRequestSha256(renewed) },
    })
    expect(result.analysed).toHaveLength(3)
  })
})
