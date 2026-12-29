import { describe, expect, it } from 'vitest'
import { judgePlace, readBallPath } from '../src/ball-path.js'

const domain = (frames: unknown[], more: object = {}, axes = 'height_m', lands?: object) => ({
  contact_events: [
    { anchor_frame_index: '6', extensions: { detection: { ball_3d: { lands } } } },
    { anchor_frame_index: '2', extensions: {} },
  ],
  extensions: {
    ball_trajectory_3d: {
      axes: ['frame_index', 'along_court_m', 'across_court_m', axes],
      frames,
      ...more,
    },
  },
})
const frames = Array.from({ length: 13 }, (_, frame) => [frame, frame, 4, 2])

describe('readBallPath', () => {
  it('gives seconds and metres, thinned out unless every picture is wanted', () => {
    const path = readBallPath(domain(frames), 60)!
    expect(path.points.map(point => point[1])).toEqual([0, 2, 4, 6, 8, 10, 12])
    expect(path.points[1]).toEqual([0.033, 2, 4, 2])
    expect(path).toMatchObject({ whole: false, landing: null })
    expect(readBallPath(domain(frames), 60, 0)!.points).toHaveLength(13)
  })
  it('marks what nobody saw instead of leaving it out', () => {
    const more = { correction: 'flights_v2', calculated: [[4, 7]] }
    const path = readBallPath(domain(frames, more), 60)!
    expect(path.whole).toBe(true)
    expect(path.points.map(point => point[4] ?? 0)).toEqual([0, 0, 1, 1, 0, 0, 0])
  })
  it('keeps the place on the floor and says whether it was seen', () => {
    const lands = { after_s: 5 / 60, court_pos: { x: 0.5, y: 0.5 } }
    const read = (more: object) => readBallPath(domain(frames, more, 'height_m', lands), 60)!
    const path = read({ correction: 'flights_v2' })
    expect(path.landing).toMatchObject({ along: 9, across: 4.5, seen: true })
    expect(path.landing!.at).toBeCloseTo(11 / 60)
    expect(path.points.map(point => point[1])).toContain(11)
    const hidden = { calculated: [[10, 12]] }
    expect(read(hidden).landing!.seen).toBe(false)
    const bounced = { ...lands, seen: true, calculated: true }
    expect(readBallPath(domain(frames, hidden, 'height_m', bounced), 60)!.landing!.seen).toBe(true)
    // Not calculated, and still nobody saw the ball there.
    expect(
      readBallPath(domain(frames, {}, 'height_m', { ...lands, seen: false }), 60),
    ).toMatchObject({ landing: { seen: false } })
  })
  it('knows when there is none', () => {
    expect(readBallPath({}, 60)).toBeNull()
    expect(readBallPath(domain(frames, {}, 'feet'), 60)).toBeNull()
    expect(readBallPath(domain([[0, 1, 2, 3]]), 60)).toBeNull()
  })
})

it('calls nothing that is close to a line', () => {
  expect(judgePlace(14, 4)).toBe('in')
  expect(judgePlace(19, 4)).toBe('out')
  expect(judgePlace(14, -1)).toBe('out')
  expect(judgePlace(17.8, 4)).toBeNull()
  expect(judgePlace(14, 9.3)).toBeNull()
})
