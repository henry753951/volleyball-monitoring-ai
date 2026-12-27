import { describe, it, expect } from 'vitest'
import {
  contactDetail,
  applyMotionPreset,
  selectedMotionPreset,
  motionDefaults,
  motionEnabled,
  motionPresets,
  motionPerson,
  motionFocus,
  motionPanels,
  programmePanels,
  programmeBall,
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
  it('keeps raw diagnostics off the picture and suppresses duplicate or empty observations', () => {
    const p = { ...person(0, 1), action: 'spiking', detail: 'spike', height: 0.52, body: 'jumping' }
    const fr = { ...frame(p), group: 'right spike', phase: 'spike', ball: [2, 6, 2.67] }
    expect(motionPanels(fr, p, motionDefaults, true)).toEqual([])
    expect(
      motionPanels(
        fr,
        p,
        {
          ...motionPresets.技術,
          joints3d: true,
          trackIds: true,
          ballXYZ: true,
          groundXY: true,
          confidence: true,
        },
        true,
      ),
    ).toEqual([
      { kind: 'group', rows: [['', '右隊扣球']] },
      { kind: 'ball', rows: [['球高', '2.7 m']] },
      { kind: 'player', rows: [['離地', '52 cm']] },
    ])
    expect(motionPanels(frame(), null, motionPresets.技術, true)).toEqual([])
    expect(motionPanels(fr, p, { ...motionDefaults, action: true }, false, '8')).toEqual([
      { kind: 'player', rows: [['#8', '扣球']] },
    ])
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

it('keeps predictions, anonymous motion and duplicate court readouts off the programme', () => {
  const p = { ...person(1, 1), skill: '', detail: 'side-step', height: 0 }
  const fr = { ...frame(p), group: 'right winpoint', phase: 'dead', ball: [3, 6, 1.68] }
  const opts = { ...motionDefaults, info: true }
  const rows = motionPanels(fr, p, opts, true)
  expect(rows.map(r => r.kind)).toEqual(['group', 'ball', 'player'])
  expect(programmePanels(rows, true, false)).toEqual([])
  expect(programmePanels(rows, false, false).map(r => r.kind)).toEqual(['ball'])
  const named = motionPanels(fr, p, opts, true, '12')
  expect(programmePanels(named, true, false)).toEqual([])
  expect(programmePanels(named, true, false, 'coach')).toEqual([
    { kind: 'player', rows: [['#12', '側移']] },
  ])
  expect(programmePanels(named, true, true)).toEqual([])
})

it('shows one ball description even when the team prediction conflicts', () => {
  const fr = { ...frame(), group: 'left spike', phase: 'set', ball: [0, 1, 2.2] }
  const opts = { ...motionDefaults, info: true }
  expect(programmeBall(motionPanels(fr, null, opts, true))).toEqual([
    ['', '舉球'],
    ['球高', '2.2 m'],
  ])
  expect(programmeBall(motionPanels({ ...fr, phase: 'spike' }, null, opts, true))[0]).toEqual([
    '',
    '左隊扣球',
  ])
  expect(
    programmeBall(
      motionPanels({ ...fr, group: 'right winpoint', phase: 'dead' }, null, opts, true),
    ),
  ).toEqual([['球高', '2.2 m']])
})

it('keeps live height without a false winner or dead ball in every playback view', () => {
  const raw = motionPanels(
    { ...frame(), group: 'left winpoint', phase: 'dead', ball: [4, 6, 4] },
    null,
    motionPresets.技術,
    true,
  )
  for (const scope of ['annotation', 'coach', 'stage'] as const) {
    expect(programmePanels(raw, false, false, scope)).toEqual([
      { kind: 'ball', rows: [['球高', '4.0 m']] },
    ])
  }
})

it('keeps one detail at the hit and never borrows another player’s jump', () => {
  const frames = [
    frame({ ...person(9, 1), height: 0.34 }),
    frame({ ...person(9, 1), height: 0.12 }),
  ]
  const opts = { ...motionDefaults, lift: true }
  expect(contactDetail(frames, 0, 9, opts, '殺球', true)).toBe('離地 34 cm')
  expect(contactDetail(frames, 0, 4, opts, '殺球', true)).toBeUndefined()
  expect(contactDetail(frames, 0, 9, opts, '舉球', false)).toBe('舉球 · 離地 34 cm')
  expect(contactDetail([], 0, 9, opts, '舉球', false)).toBe('舉球')
})

it('only replaces overlays, preserving playback, angle and zoom in every camera mode', () => {
  for (const view of ['video', 'follow', 'figure', 'window', 'split'] as const) {
    const playback = {
      view,
      autoHighlight: false,
      autoOrbit: false,
      orbitHighlight: false,
      closeView: true,
      reprise: 'slow' as const,
      smooth: false,
      angle: 134,
      zoom: true,
      rate: 0.25,
    }
    const original = {
      ...motionDefaults,
      ...playback,
      maskNet: true,
      groundXY: true,
      maskBall: true,
      parts: true,
      masks: true,
      info: true,
    }
    for (const name of ['關閉', '對外', '教練', '技術'] as const) {
      const result = applyMotionPreset(original, name)
      expect(result).toMatchObject({
        ...playback,
        maskNet: false,
        maskBall: false,
        masks: false,
        parts: false,
        groundXY: false,
      })
      expect(selectedMotionPreset(result)).toBe(name)
      expect(original.masks).toBe(true)
      if (name === '關閉') expect(motionEnabled({ ...result, view: 'video' })).toBe(false)
    }
  }
})
