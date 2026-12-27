import { describe, it, expect } from 'vitest'
import {
  motionDefaults,
  motionEnabled,
  motionPresets,
  motionPerson,
  motionFocus,
  smoothedPerson,
  monoTrail,
  type MotionFrame,
  type MotionPerson,
} from './motionLayers'

function person(id: number | null, sourceId: number, x = 0): MotionPerson {
  return {
    id,
    sourceId,
    box: [x, 1, x + 1, 3],
    uv: [[x, 1]],
    xyz: [[x, 1, 2]],
    ground: [x, 1, 0],
    foot: [x, 1],
    height: 0,
    airborne: false,
    action: 'standing',
    body: 'standing',
    skill: 'none',
    detail: 'stand',
    prob: 1,
  }
}
function frame(...people: MotionPerson[]): MotionFrame {
  return { people, phase: null, group: null, ball: null }
}
describe('optional motion layers', () => {
  it('leaves the original video visible outside the highlight by default', () => {
    expect(motionEnabled(motionDefaults)).toBe(false)
    expect(motionEnabled(motionPresets.關閉)).toBe(false)
    expect(motionEnabled({ ...motionDefaults, masks: true })).toBe(true)
  })
  it('preserves track zero and a selected highlight over a nearer touch', () => {
    const hits = [
      { frame: 1, trackId: 0 },
      { frame: 2, trackId: null },
      { frame: 5, trackId: 9 },
    ]
    expect(motionFocus(hits, 2)).toBe(0)
    expect(motionFocus(hits, 5, 0)).toBe(0)
    expect(motionFocus([], 5)).toBeNull()
  })
  it('bridges a short missing assignment only for the same provider track', () => {
    const frames = [
      frame(person(4, 8)),
      frame(person(null, 8)),
      frame(person(3, 8)),
      frame(person(null, 9)),
      frame(),
      frame(person(null, 8)),
    ]
    expect(motionPerson(frames, 1, 4)?.sourceId).toBe(8)
    for (const at of [2, 3, 5]) expect(motionPerson(frames, at, 4)).toBeNull()
  })
  it('keeps smoothing local to the player and leaves source positions untouched', () => {
    const p = person(3, 9, 1)
    const row = smoothedPerson([frame(person(3, 9, 4)), frame(p), frame(person(2, 9, 50))], 1, p)
    expect(row.uv).toEqual([[2, 1]])
    expect(row.ground).toEqual([2, 1, 0])
    expect(p.ground).toEqual([1, 1, 0])
  })
  it('does not join a Mono trail across missing samples', () => {
    const ball = [10, 3, 1]
    const seq = [{ ...frame(), ball }, frame(), { ...frame(), ball }]
    expect(monoTrail(seq, 1)).toEqual([])
    expect(monoTrail(seq, 2)).toEqual([ball])
  })
})
