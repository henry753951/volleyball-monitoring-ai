import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CUE,
  DEFAULT_LAYERS,
  openingScene,
  parseStageAir,
  parseStageCue,
  parseStageLayers,
  type StageCue,
} from './stageLink'

const rally = { kind: 'rally', rallyId: 'r' } as const
const cue: StageCue = { ...DEFAULT_CUE, sceneId: 'a', scene: rally, takenAt: 1_000 }

describe('stage link', () => {
  it('reads a cue from before the AI layers', () => {
    const { layers: _layers, takenAt: _takenAt, ...old } = cue
    expect(parseStageCue(old)).toMatchObject({ scene: rally, layers: DEFAULT_LAYERS, takenAt: 0 })
  })
  it('keeps the layers it can read', () => {
    expect(parseStageLayers({ boxes: true, ball: 'x' })).toEqual({ ...DEFAULT_LAYERS, boxes: true })
    expect(parseStageLayers(null)).toEqual(DEFAULT_LAYERS)
  })
  it('no longer knows a replay that stands on its last picture', () => {
    const playback = { matchEnd: 'stop', after: 'hold', rate: 1 } as never
    expect(parseStageCue({ ...cue, playback })?.playback).toEqual({
      matchEnd: 'stop',
      after: 'match',
      rate: 1,
    })
  })
  it('refuses a scene it does not know', () => {
    expect(parseStageAir({ sceneId: 'a', scene: { kind: 'rally' } })).toBeNull()
  })

  it('plays a replay again only right after a reload', () => {
    expect(openingScene(cue, null, 3_000)).toEqual(rally)
    expect(openingScene(cue, null, 100_000)).toEqual({ kind: 'live' })
  })
  it('opens on what the big screen went on to by itself', () => {
    const air = { sceneId: 'a', scene: { kind: 'live' } as const, at: 2_000 }
    expect(openingScene(cue, air, 3_000)).toEqual({ kind: 'live' })
    // A newer cue wins over an old report.
    expect(openingScene(cue, { ...air, sceneId: 'b' }, 3_000)).toEqual(rally)
  })
  it('keeps a board however old it is', () => {
    expect(openingScene({ ...cue, scene: { kind: 'sets' } }, null, 9e9)).toEqual({ kind: 'sets' })
  })
})

it('keeps a side-out reel when the director sends it to the stage', () => {
  const scene = { kind: 'reel', reel: 'sideout', setNumber: 2, rosterEntryId: null }
  expect(parseStageCue({ ...cue, scene })?.scene).toEqual(scene)
  expect(parseStageCue({ ...cue, scene: { ...scene, reel: 'other' } })).toBeNull()
})
