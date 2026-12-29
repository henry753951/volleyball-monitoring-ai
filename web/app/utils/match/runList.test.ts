import { describe, expect, it } from 'vitest'
import type { StreamSnapshot } from '~/lib/match/operationsMonitor'
import { runRows, runState } from './runList'

const now = Date.parse('2026-12-25T12:00:00Z')
const capture = (sourceKind: string, status: string, health = 'HEALTHY', started = true) => ({
  id: 'c',
  sourceKind,
  status,
  health,
  startedAt: started ? '2026-12-25T10:00:00Z' : null,
  endedAt: null,
})
const stream = (part: object = {}) =>
  ({
    captureSessionId: 'c',
    updatedAt: '2026-12-25T11:59:00Z',
    sourceDurationUs: '1000',
    sourceWork: null,
    program: { indexedDurationUs: '425' },
    ...part,
  }) as unknown as StreamSnapshot
const label = (
  captures: ReturnType<typeof capture>[],
  facts: Partial<Parameters<typeof runState>[1]> = {},
) => {
  const state = runState(
    { captureSessions: captures },
    { played: false, working: false, now, ...facts },
  )
  return [state.kind, state.label]
}

describe('what happens with a match now, in one word', () => {
  it('knows a stream', () => {
    expect(label([capture('rtmp', 'LIVE')])).toEqual(['live', '直播中'])
    expect(label([capture('rtmp', 'LIVE', 'OFFLINE')])).toEqual(['lost', '畫面斷了'])
    expect(label([capture('rtmp', 'STARTING', 'STARTING', false)])).toEqual(['waiting', '等來源'])
    expect(label([])).toEqual(['waiting', '等來源'])
  })
  it('knows how far a film is, and when it stands still', () => {
    const film = [capture('local_mp4', 'LIVE')]
    expect(label(film, { stream: stream() })).toEqual(['reading', '讀影片 42%'])
    expect(label(film)).toEqual(['reading', '讀影片'])
    // The worker still says that it is there; only the time tells.
    const old = stream({ completionRequestedAt: '2026-12-25T05:00:00Z' })
    expect(label([capture('local_mp4', 'STOPPING')], { stream: old })).toEqual(['failed', '出錯'])
    expect(label([capture('local_mp4', 'STOPPING')], { stream: stream() })[0]).toBe('reading')
  })
  it('is done only when nothing is worked on', () => {
    const film = [capture('local_mp4', 'FINISHED')]
    expect(label(film, { working: true })).toEqual(['analysing', '分析中'])
    expect(label(film)).toEqual(['done', '完成'])
  })
  it('counts a failed source as done when there are points', () => {
    const failed = [capture('youtube_live', 'FAILED')]
    expect(label(failed)).toEqual(['failed', '出錯'])
    expect(label(failed, { played: true })).toEqual(['done', '完成'])
  })
})

it('puts live first, then work, then what needs a hand, then the rest', () => {
  const match = (id: string, captureSessions: ReturnType<typeof capture>[]) => ({
    id,
    title: id,
    status: 'LIVE',
    teams: [],
    sets: [],
    captureSessions,
  })
  const rows = runRows(
    [
      match('done', [capture('rtmp', 'FINISHED')]),
      match('empty', []),
      match('failed', [capture('local_mp4', 'FAILED')]),
      match('work', [capture('local_mp4', 'FINISHED')]),
      match('live', [capture('rtmp', 'LIVE')]),
    ],
    [],
    [
      { matchId: 'work', status: 'QUEUED' },
      { matchId: 'done', status: 'COMPLETED' },
    ],
    now,
  )
  expect(rows.map(row => row.id)).toEqual(['live', 'work', 'failed', 'empty', 'done'])
  expect(rows.map(row => row.busy)).toEqual([true, true, false, false, false])
})
