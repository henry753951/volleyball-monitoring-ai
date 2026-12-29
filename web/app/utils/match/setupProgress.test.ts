import { describe, expect, it } from 'vitest'
import type { FilmUpload } from '~/composables/match/useUploads'
import type { RallyScanState } from '~/lib/match/rallyScan'
import {
  analysisStep,
  canSearch,
  currentCapture,
  sizeText,
  sourceStep,
  timeText,
} from './setupProgress'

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
  startedAt: new Date().toISOString(),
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
    const since = (hours: number) => ({
      startedAt: new Date(Date.now() - hours * 3_600_000).toISOString(),
    })
    const title = (hours: number) =>
      sourceStep(null, capture('local_mp4', 'STOPPING', since(hours))).title
    expect([title(1), title(7)]).toEqual(['正在讀影片', '讀影片停住了'])
    const cut = sourceStep(null, capture('local_mp4', 'STOPPING', since(7)))
    expect(analysisStep(cut, 2, 2)).toMatchObject({
      title: '分析完了',
      line: '影片最後一段讀不到。',
    })
    expect(analysisStep(cut, 0, 0).title).toBe('讀影片停住了')
    // The same for a source that broke: at first it is a fault, days later the match is just over.
    const broken = (hours: number, found: number) =>
      analysisStep(sourceStep(null, capture('youtube_live', 'FAILED', since(hours))), found, found)
        .title
    expect([broken(1, 5), broken(30, 5), broken(30, 0)]).toEqual([
      '直播斷了',
      '分析完了',
      '直播斷了',
    ])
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
  it('shows the search for rallies in the same line', () => {
    const done = sourceStep(null, capture('local_mp4', 'FINISHED'))
    const scan = (part: Partial<RallyScanState>) =>
      ({ status: 'RUNNING', progress: 0.42, error_message: null, ...part }) as RallyScanState
    const title = (found: number, state: RallyScanState | null, search = false) =>
      analysisStep(done, found, found, state, search).title
    expect(title(117, scan({}))).toBe('正在找每一球 42%')
    expect(title(0, scan({ live: true, following: true }))).toBe('正在找每一球')
    expect(title(3, scan({ live: true, following: false }))).toBe('沒有在找球')
    const onAir = sourceStep(null, capture('rtmp', 'LIVE'))
    const paused = analysisStep(onAir, 1, 1, scan({ live: true, following: false }))
    expect(paused).toMatchObject({ title: '收到畫面', state: 'running' })
    expect(paused.line).toContain('沒有在找球')
    expect(title(0, null, true)).toBe('還沒找過每一球')
    expect(title(0, scan({ status: 'FAILED' }), true)).toBe('沒有找完每一球')
    expect(title(0, scan({ status: 'COMPLETED' }))).toBe('沒有找到任何一球')
    expect(title(117, null, true)).toBe('分析完了')
    const failed = sourceStep(null, capture('youtube_live', 'FAILED'))
    expect(analysisStep(failed, 5, 5, scan({})).title).toBe('正在找每一球 42%')
    expect(analysisStep(failed, 5, 5, null, true).state).toBe('failed')
  })
  it('offers the search only where nobody looked, or not at everything', () => {
    const now = Date.parse('2026-12-25T12:00:00Z')
    const film = (status: string, endedAt: string | null, ranges = 1) => ({
      status,
      endedAt,
      timeline: { availableRanges: Array.from({ length: ranges }) } as never,
    })
    const old = film('FINISHED', '2026-08-20T12:00:00Z')
    const scan = (status: string, error_message: string | null = null) =>
      ({ status, error_message }) as RallyScanState
    expect(canSearch(old, null, now)).toBe(true)
    expect(canSearch(old, undefined, now)).toBe(false)
    expect(canSearch(old, scan('FAILED'), now)).toBe(true)
    expect(canSearch(old, scan('COMPLETED'), now)).toBe(false)
    expect(canSearch(old, scan('COMPLETED', '有一段影片無法辨識'), now)).toBe(true)
    expect(canSearch(old, scan('RUNNING'), now)).toBe(false)
    // It begins by itself a moment after the film.
    expect(canSearch(film('FINISHED', '2026-12-25T11:58:00Z'), null, now)).toBe(false)
    expect(canSearch(film('LIVE', null), null, now)).toBe(false)
    expect(canSearch(film('FAILED', '2026-08-20T12:00:00Z', 0), null, now)).toBe(false)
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
