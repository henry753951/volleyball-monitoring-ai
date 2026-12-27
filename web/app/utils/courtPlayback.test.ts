import { ANALYSIS_PLAYER_FLAG, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { describe, expect, it } from 'vitest'
import { courtSeconds, createCourtSampler } from './courtPlayback'

const sides = new Map([
  [0, 'left'],
  [1, 'right'],
] as const)

function clip(ids = [0, 0, 0], start = -0.1) {
  return {
    analysisId: 'run',
    startFrameIndex: 20n,
    frameCount: ids.length,
    frameOffsets: Array.from({ length: ids.length + 1 }, (_, i) => i),
    trackIds: ids,
    playerFlags: ids.map(() => ANALYSIS_PLAYER_FLAG.courtPosition),
    courtPositions: ids.map((_, i) => ({ x: start + 0.02 * i, y: 0.41 + 0.04 * i })),
  } as AnalysisFrameChunk
}

describe('court playback between displayed frames', () => {
  it('uses the actual frame interval for the 3D ball, including a nonzero clip origin', () => {
    const timeline = ['22000', '122000', '172000']
    expect(courtSeconds(0, 0.25, 0.022, timeline, 60)).toBeCloseTo(0.047)
    expect(courtSeconds(1, 0.25, 0.122, timeline, 60)).toBeCloseTo(0.047)
    expect(courtSeconds(1, 1.5, 0.122, timeline, 60)).toBeCloseTo(0.147)
    expect(courtSeconds(2, 2, 0.179, timeline, 60)).toBe(0.172)
    expect(courtSeconds(10, 10.5, 1, undefined, 10)).toBeCloseTo(1.05)
    expect(courtSeconds(10, 10, 0.999, undefined, 10)).toBe(0.999)
    expect(courtSeconds(-1, -1, 0, undefined, 10)).toBe(0)
  })
  it('interpolates an out-of-court track at each screen refresh without changing the samples', () => {
    const sample = createCourtSampler()
    const chunk = clip()
    const source = structuredClone(chunk.courtPositions)
    const first = sample(chunk, 20, 20, sides)
    expect(sample(chunk, 20, 20.25, sides)[0]?.x).toBeCloseTo(-0.095)
    expect(sample(chunk, 20, 20.5, sides)[0]?.x).toBeCloseTo(-0.09)
    expect(sample(chunk, 21, 20.5, sides)[0]?.x).toBeCloseTo(-0.09)
    expect(sample(chunk, 20, 20.75, sides)[0]?.y).toBeCloseTo(0.44)
    expect(sample(chunk, 20, 20, sides)).toBe(first)
    expect(chunk.courtPositions).toEqual(source)
  })
  it('holds across absent or switched tracks and resets on seeks, new chunks and team mapping', () => {
    const sample = createCourtSampler()
    const chunk = clip([0, 1, 0])
    expect(sample(chunk, 20, 20.75, sides)[0]?.x).toBeCloseTo(-0.1)
    expect(sample(chunk, 22, 22.75, sides)[0]?.x).toBeCloseTo(-0.06)
    expect(sample(chunk, 21, 21.25, sides)[0]?.trackId).toBe(1)
    expect(sample(chunk, 20, 20.5, sides)[0]?.trackId).toBe(0)
    expect(sample(chunk, 20, 20.5, new Map())).toHaveLength(0)
    const next = clip([0, 0], 1.1)
    expect(sample(next, 20, 20.5, sides)[0]?.x).toBeCloseTo(1.11)
    expect(sample(null, 20, 20.5, sides)).toHaveLength(0)
    expect(sample(next, 19, 19.8, sides)).toHaveLength(0)
  })
})
