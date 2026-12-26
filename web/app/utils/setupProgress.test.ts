import { describe, expect, it } from 'vitest'
import type { FilmUpload } from '../composables/useUploads'
import { analysisStep, currentCapture, sizeText, sourceStep, timeText } from './setupProgress'

const upload = (part: Partial<FilmUpload>): FilmUpload => ({
  matchId: 'm',
  file: new File([], 'a.mp4'),
  picture: null,
  state: 'sending',
  sent: 0,
  total: 100,
  secondsLeft: null,
  error: null,
  ...part,
})
const capture = (sourceKind: string, status: string, part = {}) => ({
  id: 'c',
  sourceKind,
  status,
  health: 'HEALTHY',
  startedAt: '2026-12-25T00:00:00Z',
  sourceDurationUs: null,
  timeline: null,
  ...part,
})

describe('what happens with the film', () => {
  it('follows the upload', () => {
    const half = sourceStep(
      upload({ sent: 1024 ** 3, total: 2 * 1024 ** 3, secondsLeft: 300 }),
      null,
    )
    expect(half).toMatchObject({ state: 'running', title: '影片傳上來 50%', share: 0.5 })
    expect(half.line).toContain('1.0 GB／2.0 GB，還要大約 5 分鐘')
    expect(sourceStep(upload({ state: 'failed', error: '斷線' }), null)).toMatchObject({
      state: 'failed',
      line: '斷線',
    })
    expect(sourceStep(upload({ state: 'received' }), null).state).toBe('running')
  })
  it('follows the reading of a film', () => {
    const timeline = { captureStartTimeUs: '0', ingestFrontierCaptureTimeUs: '25' } as never
    expect(
      sourceStep(null, capture('local_mp4', 'LIVE', { sourceDurationUs: '100', timeline })),
    ).toMatchObject({ title: '影片讀到 25%', share: 0.25 })
    expect(sourceStep(null, capture('local_mp4', 'FAILED')).state).toBe('failed')
  })
  it('waits for a stream and says when it breaks', () => {
    expect(sourceStep(null, capture('rtmp', 'STARTING')).title).toBe('等你開始推流')
    expect(sourceStep(null, capture('rtmp', 'LIVE')).title).toBe('收到畫面')
    expect(sourceStep(null, capture('rtmp', 'LIVE', { health: 'OFFLINE' })).title).toBe('畫面斷了')
    expect(sourceStep(null, null).state).toBe('none')
    expect(sourceStep(null, capture('rtmp', 'FINISHED', { startedAt: null })).state).toBe('none')
  })
  it('goes on with the analysis when the film is in', () => {
    const done = sourceStep(null, capture('local_mp4', 'FINISHED'))
    expect(analysisStep(done, 10, 4)).toMatchObject({ title: '正在分析，還有 6 球', share: 0.4 })
    expect(analysisStep(done, 10, 10)).toMatchObject({ state: 'done', title: '分析完了' })
  })
  it('takes the source that runs, and a failed one only when there is no other', () => {
    const list = [capture('rtmp', 'FAILED'), capture('rtmp', 'FINISHED'), capture('rtmp', 'FAILED')]
    expect(currentCapture(list)?.status).toBe('FINISHED')
    expect(currentCapture([...list, capture('rtmp', 'LIVE')])?.status).toBe('LIVE')
    expect(currentCapture(list.slice(0, 1))?.status).toBe('FAILED')
    expect(currentCapture([])).toBeNull()
  })
  it('writes sizes and times for people', () => {
    expect(sizeText(1_572_864)).toBe('2 MB')
    expect(timeText(20)).toBe('不到 1 分鐘')
    expect(timeText(5_400)).toBe('大約 1 小時 30 分')
  })
})
