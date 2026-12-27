import { ANALYSIS_BALL_FLAG, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { describe, it, expect } from 'vitest'
import { followCrop, followEntry, frameFollow, rallyCrop, softFrame } from './framing'
import { motionPerson, type MotionMedia, type MotionPerson } from '../../utils/motionLayers'

function scene(at: (i: number) => number | null): MotionMedia {
  return {
    width: 1000,
    height: 500,
    version: 1,
    runId: 'test',
    sha256: 'test',
    frames: Array.from({ length: 160 }, (_, i) => {
      const x = at(i)
      const player: MotionPerson = {
        box: [Number(x) - 25, 150, Number(x) + 25, 260],
        id: 5,
        sourceId: x === 900 ? 2 : 1,
        ground: null,
        foot: null,
        height: null,
        uv: [],
        xyz: null,
        airborne: false,
        action: '',
        body: '',
        detail: '',
        skill: '',
        prob: 1,
      }
      return { people: x === null ? [] : [player], ball: null, phase: null, group: null }
    }),
  }
}
describe('source camera', () => {
  it('starts wide when the first track arrives late and never repeats the entrance after a seek', () => {
    const entry = followEntry()
    expect(entry.elapsed(16.046, 15.6, false)).toBe(0)
    expect(entry.elapsed(16.246, 15.6, false)).toBeCloseTo(0.2)
    entry.seek(15.6)
    expect(entry.elapsed(16.3, 15.6, false)).toBeCloseTo(0.7)
    entry.reset()
    expect(entry.elapsed(6, 0, true)).toBe(6)
    expect(entry.elapsed(6.2, 0, false)).toBe(6.2)
  })
  it('opens and leaves ordinary follow in the same wide composition as an edit', () => {
    const target = { x: 0.33, y: 0.53, zoom: 2 }
    const wide = { x: 0.5, y: 0.5, zoom: 1 }
    expect(frameFollow(target, 0, 4)).toEqual(wide)
    expect(frameFollow(target, 4, 0)).toEqual(wide)
    expect(frameFollow(target, 2, 2)).toBe(target)
    expect(frameFollow({ ...target, x: 0.25 }, 0.779, 2).x).toBeCloseTo(0.25, 6)
    expect(frameFollow(target, 0.39, 4).zoom).toBeCloseTo(Math.SQRT2)
  })
  it('rejects a two-frame identity swap and never replaces an unrelated track', () => {
    const media = scene(i => (i === 70 || i === 71 ? 900 : 160))
    const hits = [{ frame: 60, trackId: 5 }]
    expect(motionPerson(media.frames, 70, 5)).toBeNull()
    expect(motionPerson(media.frames, 71, 5)).toBeNull()
    expect(followCrop(media, 70, hits, null, true).x).toBeCloseTo(
      followCrop(media, 32, hits, null, true).x,
    )
    expect(media.frames[70]?.people[0]?.sourceId).toBe(2)
  })
  it('eases through a gap to full frame and yields identical crops when seeking backwards', () => {
    const m = scene(i => (i < 40 ? 90 : i < 120 ? null : 900))
    const hits = [{ frame: 10, trackId: 5 }]
    const crops = m.frames.map((_, i) => followCrop(m, i, hits, null, true))
    expect(crops[80]?.zoom).toBeCloseTo(1, 3)
    for (let i = crops.length - 1; i > 0; i--) {
      const { x, y, zoom } = crops[i]!
      expect(Math.abs(x - crops[i - 1]!.x) * zoom).toBeLessThan(0.05)
      expect(Math.min(x, y, 1 - x, 1 - y)).toBeGreaterThanOrEqual(0.5 / zoom - 1e-9)
      expect(followCrop(m, i, hits, null, true)).toEqual(crops[i])
    }
  })
  it('holds the impact crop, releases to full frame and softens both edges', () => {
    const m = scene(() => 100)
    const at = (progress: number) =>
      rallyCrop(m, 60, { hitFrame: 60, trackId: 5, progress }, true, { x: 0.9, y: 0.8 })
    expect(at(0)).toEqual({ x: 0.5, y: 0.5, zoom: 1 })
    expect(at(1)).toEqual(at(0))
    expect(at(0.5).zoom).toBeGreaterThan(1.5)
    expect(at(0.501).zoom).toBeCloseTo(at(0.5).zoom, 5)
    expect(softFrame(1, 0.25)).toBeLessThan(0.75)
    expect(softFrame(-0.2, 0.25)).toBeGreaterThan(0.25)
  })
})

describe('one approach and one release', () => {
  const media = scene(() => 300)
  const edit = { hitFrame: 60, trackId: 5, flightEndFrame: 84, flightPortion: 0.6, landed: true }
  function segment(start: number, length: number, missing: number[] = []) {
    return {
      startFrameIndex: BigInt(start),
      frameCount: length,
      ballFramePositions: Array.from({ length }, (_, i) => ({
        x: Math.round(65535 * (0.29 + (start + i - 60) * 0.024)),
        y: 30000,
      })),
      ballFlags: Array.from({ length }, (_, i) =>
        missing.includes(start + i) ? 0 : ANALYSIS_BALL_FLAG.framePosition,
      ),
    } as unknown as AnalysisFrameChunk
  }
  const to = { x: 0.86, y: 0.46 }
  const sample = (at: number, data: AnalysisFrameChunk[]) =>
    rallyCrop(media, at, { ...edit, frameTime: at, progress: (at - 20) / 80 }, true, to, data)
  it('never resizes at the hold, keeps the destination through landing and settles at full width once', () => {
    const data = [segment(60, 25)]
    const path = Array.from({ length: 401 }, (_, i) => sample(20 + i / 5, data))
    const impact = path[200]!
    expect(impact.zoom).toBeGreaterThan(2)
    for (let i = 0; i <= 20; i++) {
      expect(
        rallyCrop(media, 60, { ...edit, impact: i / 20, progress: 0.5 }, true, to, data),
      ).toEqual(impact)
    }
    for (let i = 1; i < path.length; i++) {
      const change = path[i]!.zoom - path[i - 1]!.zoom
      if (i <= 200) expect(change).toBeGreaterThanOrEqual(-1e-8)
      else expect(change).toBeLessThanOrEqual(1e-8)
    }
    expect(path[320]!.zoom).toBeGreaterThan(1.6)
    expect(path[320]!.x).toBeGreaterThan(0.65)
    expect(path.at(-1)).toEqual({ x: 0.5, y: 0.5, zoom: 1 })
  })
  it('preserves framing across a data boundary and ignores isolated detections in a dropout', () => {
    const missing = [70, 71, 72, 73, 74, 75]
    const single = [segment(60, 25, missing)]
    const split = [segment(60, 12, missing), segment(72, 13, missing)]
    const noise = segment(
      60,
      25,
      missing.filter(i => i !== 72),
    )
    noise.ballFramePositions[12] = { x: 0, y: 0 }
    for (let i = 68; i <= 79; i += 0.25) {
      const expected = sample(i, single)
      expect(sample(i, split)).toEqual(expected)
      expect(sample(i, [noise])).toEqual(expected)
    }
  })
})

describe('first attack and block in one camera move', () => {
  const edit = {
    trackId: 5,
    hitFrame: 60,
    block: { frame: 62, trackId: 8, seconds: 1.03 },
    flightEndFrame: 82,
    flightPortion: 0.5,
    progress: 0.5,
  }
  function pair() {
    const m = scene(() => 370)
    for (const f of m.frames) {
      const a = f.people[0]!
      a.ground = [7.1, 4, 0]
      a.xyz = Array.from({ length: 17 }, () => [7.1, 4, 1.5])
      f.people.push({
        ...a,
        id: 8,
        sourceId: 9,
        ground: [9.5, 4, 0],
        box: [590, 140, 660, 280],
        xyz: a.xyz.map(() => [9.5, 4, 1.5]),
      })
    }
    return m
  }
  it('holds both boxes and an incoming high ball, then follows the rebound rather than the original direction', () => {
    const m = pair()
    const data = {
      startFrameIndex: 60n,
      frameCount: 3,
      ballFramePositions: [
        { x: 26500, y: 12400 },
        { x: 29600, y: 10200 },
        { x: 32100, y: 9700 },
      ],
      ballFlags: [1, 1, 1].map(() => ANALYSIS_BALL_FLAG.framePosition),
    } as unknown as AnalysisFrameChunk
    const at = (frameTime: number) =>
      rallyCrop(
        m,
        frameTime,
        { ...edit, frameTime, progress: 0.5 + (frameTime - 60) / 88 },
        true,
        { x: 0.13, y: 0.61 },
        data,
      )
    const start = at(60)
    expect(start.x).toBeGreaterThan(0.45)
    expect(at(61).x).toBeGreaterThan(start.x)
    expect(at(62).x).toBeGreaterThan(at(61).x)
    expect(at(82).x).toBeLessThan(0.4)
    expect(at(104)).toEqual({ x: 0.5, y: 0.5, zoom: 1 })
    for (let i = 0; i <= 20; i++) {
      const crop = at(60 + i / 10)
      expect(crop.zoom).toBeCloseTo(start.zoom, 8)
      for (const [x, y] of [
        [0.345, 0.52],
        [0.66, 0.56],
        [0.49, 0.148],
      ] as const) {
        expect(Math.max(Math.abs(crop.x - x), Math.abs(crop.y - y)) * crop.zoom).toBeLessThan(0.49)
      }
    }
  })
  it('uses the original camera for a missing track, identity change, non-opponent or unavailable 3D', () => {
    const at = (m: MotionMedia, block: typeof edit.block | undefined) =>
      rallyCrop(m, 62, { ...edit, block, progress: 0.525 }, true, { x: 0.2, y: 0.4 })
    for (const mutate of [
      (p: MotionPerson) => {
        p.id = null
        p.sourceId = 33
      },
      (p: MotionPerson) => {
        p.sourceId = 10
      },
      (p: MotionPerson) => {
        p.ground = [8, 3, 0]
      },
      (p: MotionPerson) => {
        p.xyz = null
      },
    ]) {
      const m = pair()
      mutate(m.frames[62]!.people[1]!)
      expect(at(m, edit.block)).toEqual(at(m, undefined))
    }
  })
})
