import { describe, it, expect } from 'vitest'
import { followCrop, rallyCrop, softFrame } from './framing'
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
