import { describe, it, expect } from 'vitest'
import {
  motionDefaults,
  motionEnabled,
  motionPresets,
  motionPerson,
  motionFocus,
  motionPanels,
  motionLabels,
  motionSegments,
  needsSegments,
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
  it('can request each independent layer without enabling any others', () => {
    const keys = [
      'motionBoxes',
      'trackIds',
      'action',
      'confidence',
      'body',
      'lift',
      'groundXY',
      'group',
      'phase',
      'ballXYZ',
      'joints3d',
      'maskNet',
      'maskCourt',
      'maskBall',
    ] as const
    for (const key of keys) {
      expect(motionDefaults[key]).toBe(false)
      const options = { ...motionDefaults, [key]: true }
      expect(motionEnabled(options)).toBe(true)
      expect(needsSegments(options)).toBe(key.startsWith('mask'))
      expect(needsSegments({ ...options, view: 'figure' })).toBe(false)
    }
    expect(motionEnabled({ ...motionDefaults, parts: true })).toBe(false)
  })
  it('separates the scene masks for match playback while keeping existing controls intact', () => {
    const people = { ...motionDefaults, masks: true }
    expect(motionSegments(people, 'coach')).toEqual({
      people: true,
      court: false,
      net: false,
      ball: false,
    })
    expect(motionSegments({ ...motionDefaults, maskNet: true }, 'coach')).toEqual({
      people: false,
      court: false,
      net: true,
      ball: false,
    })
    for (const scope of ['annotation', 'stage'] as const) {
      expect(motionSegments(people, scope)).toEqual({
        people: true,
        court: true,
        net: true,
        ball: true,
      })
    }
  })
  it('keeps provider IDs distinct, preserves off-court values and separates confidence from labels', () => {
    const p = {
      ...person(0, 14, -1.2),
      action: 'digging',
      detail: 'serve reception',
      skill: 'receiving',
      prob: 0.923,
    }
    expect(motionLabels(p, motionDefaults)).toEqual([])
    expect(motionLabels(p, { ...motionDefaults, trackIds: true })).toEqual(['T0 / M14'])
    expect(motionLabels({ ...p, id: null }, { ...motionDefaults, trackIds: true })).toEqual([
      'T— / M14',
    ])
    expect(motionLabels(p, { ...motionDefaults, action: true })).toEqual(['接救球 / 接發球 / 接球'])
    expect(motionLabels(p, { ...motionDefaults, confidence: true })).toEqual(['動作 92%'])
    expect(motionLabels(p, { ...motionDefaults, body: true })).toEqual(['姿態 站立'])
    expect(motionLabels(p, { ...motionDefaults, lift: true })).toEqual(['離地 0 cm'])
    expect(motionLabels(p, { ...motionDefaults, groundXY: true })).toEqual(['XY -1.20, 1.00 m'])
    expect(
      motionLabels(
        { ...p, ground: null, height: null },
        { ...motionDefaults, groundXY: true, lift: true },
      ),
    ).toEqual(['離地 —', 'XY —'])
  })
  it('distinguishes the Mono coordinates, predicted ball phase and focused joint heights', () => {
    const p = { ...person(0, 1), xyz: Array.from({ length: 17 }, (_, i) => [5, 6, i / 10]) }
    const fr = { ...frame(p), group: 'left set', phase: 'spike', ball: [3, 2, 1] }
    expect(motionPanels(fr, p, motionDefaults, true)).toEqual([])
    expect(motionPanels(fr, p, { ...motionDefaults, group: true }, true)).toEqual([
      { kind: 'group', rows: [['團隊預測', '左隊舉球']] },
    ])
    const all = motionPanels(
      fr,
      p,
      { ...motionPresets.技術, trackIds: true, ballXYZ: true, joints3d: true },
      true,
      '8',
    )
    expect(all.map(item => item.kind)).toEqual(['group', 'ball', 'player', 'pose'])
    expect(all[1]?.rows[0]).toEqual(['球階段', '扣球'])
    expect(all[1]?.rows[1]?.[0]).toBe('Mono XYZ')
    expect(all[2]?.rows[0]).toEqual(['追蹤', 'T0 / M1'])
    expect(all[2]?.rows[1]?.[0]).toBe('#8')
    expect(all[3]?.rows).toHaveLength(4)
    expect(motionPanels(fr, p, motionPresets.技術, false)[1]?.rows).toHaveLength(1)
    expect(
      motionPanels(frame(), null, { ...motionDefaults, joints3d: true }, true)[0]?.rows,
    ).toEqual([['3D 骨架', '—']])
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
