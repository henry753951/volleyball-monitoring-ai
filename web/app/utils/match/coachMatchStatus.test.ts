import { describe, expect, it } from 'vitest'
import type { CaptureSession, Match } from '~/lib/app/coreDomain'
import { coachMatchStatus } from './coachMatchStatus'

function capture(overrides: Partial<CaptureSession>): CaptureSession {
  return {
    id: 'capture-1',
    ingestPath: 'youtube-live-capture-1',
    matchId: 'match-1',
    sourceKind: 'youtube_live',
    sourceLabel: null,
    sourceDurationUs: null,
    status: 'FINISHED',
    health: 'OFFLINE',
    startedAt: '2026-08-14T01:00:00.000Z',
    endedAt: '2026-08-14T02:00:00.000Z',
    timeline: null,
    ...overrides,
  }
}

function match(
  status: string,
  captureSessions: CaptureSession[] = [],
): Pick<Match, 'status' | 'captureSessions'> {
  return { status, captureSessions }
}

describe('coach match status', () => {
  it('only calls a healthy live source live', () => {
    const live = (overrides: Partial<CaptureSession>) =>
      coachMatchStatus(match('LIVE', [capture({ status: 'LIVE', ...overrides })]))
    expect(live({ health: 'HEALTHY' })).toEqual({ kind: 'live', label: '直播中' })
    expect(live({ health: 'OFFLINE' })).toMatchObject({ kind: 'lost', label: '訊號中斷' })
    expect(live({ health: 'HEALTHY', sourceKind: 'local_mp4' })).toEqual({
      kind: 'processing',
      label: '處理中',
    })
  })

  it('calls every match with a finished source finished', () => {
    for (const sourceKind of ['youtube_live', 'youtube_vod', 'local_mp4'])
      expect(coachMatchStatus(match('LIVE', [capture({ sourceKind })]))).toEqual({
        kind: 'finished',
        label: '已結束',
      })
    expect(coachMatchStatus(match('FINISHED'))).toEqual({ kind: 'finished', label: '已結束' })
  })

  it('only reports a failed video as the state when nothing was played', () => {
    const failed = match('LIVE', [capture({ status: 'FAILED' })])
    expect(coachMatchStatus(failed, true)).toMatchObject({ kind: 'finished', line: '影片不完整' })
    expect(coachMatchStatus(failed)).toMatchObject({ kind: 'failed', label: '影片失敗' })
  })

  it('knows a match without a source', () => {
    expect(coachMatchStatus(match('PLANNED'))).toEqual({ kind: 'planned', label: '未開始' })
    expect(coachMatchStatus(match('LIVE'))).toEqual({ kind: 'planned', label: '等待影片' })
  })
})
