import { describe, expect, it } from 'vitest'
import { parseBallTrack } from '../src/services/ball-track.js'

const domain = (frames: unknown[], axes = 'height_m') => ({
  extensions: {
    ball_trajectory_3d: { axes: ['frame_index', 'along_court_m', 'across_court_m', axes], frames },
  },
})

describe('parseBallTrack', () => {
  it('gives seconds and metres, thinned out', () => {
    const frames = Array.from({ length: 13 }, (_, frame) => [frame, frame, 4, 2])
    expect(parseBallTrack(domain(frames), 60)?.map(point => point[1])).toEqual([
      0, 2, 4, 6, 8, 10, 12,
    ])
    expect(parseBallTrack(domain(frames), 60)?.[1]).toEqual([0.033, 2, 4, 2])
  })
  it('knows when there is none', () => {
    expect(parseBallTrack({}, 60)).toBeNull()
    expect(
      parseBallTrack(
        domain(
          [
            [0, 1, 2, 3],
            [9, 1, 2, 3],
          ],
          'feet',
        ),
        60,
      ),
    ).toBeNull()
    expect(parseBallTrack(domain([[0, 1, 2, 3]]), 60)).toBeNull()
  })
})
