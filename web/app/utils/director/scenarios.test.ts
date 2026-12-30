import { describe, expect, it } from 'vitest'
import { DEFAULT_REPLAY_LAYERS } from '~/composables/replay/useReplayLayers'
import { DEFAULT_LAYERS } from '~/lib/stage/stageLink'
import { coachMotion } from '../replay/coachLayers'
import { directorHighlight } from './directorPlayback'
import {
  coachDefaults,
  motionDefaults,
  showsOriginalView,
  type MotionScope,
} from '../replay/motionLayers'
import { allowsMotionOption, toggleMotion } from '../replay/motionSwitches'
import {
  isScenario,
  lookChanges,
  lookParts,
  lookReplays,
  lookShows,
  nearestScenario,
  readLook,
  savedLook,
  sameLook,
  scenarioLook,
  soloLook,
  lookHints,
  scenarioNames,
  toggleLook,
  withReplays,
  type Look,
} from './scenarios'

const plain = (scope: MotionScope) =>
  readLook(
    scope === 'coach'
      ? { layers: DEFAULT_REPLAY_LAYERS, motion: coachDefaults }
      : { layers: DEFAULT_LAYERS, motion: motionDefaults },
    scope,
  )
const shown = (look: Look, scope: MotionScope) =>
  lookParts(scope)
    .filter(part => lookShows(look, part))
    .map(part => part.key)

describe('one definition of the scenarios', () => {
  it('means the same on the desk, for the coach and on the marking page', () => {
    for (const name of scenarioNames) {
      const [stage, coach, marking] = (['stage', 'coach', 'annotation'] as const).map(scope =>
        scenarioLook(name, scope, plain(scope)),
      )
      expect(lookReplays(stage!, 'stage')).toEqual(lookReplays(coach!, 'coach'))
      const both = lookParts('coach').filter(part =>
        lookParts('stage').some(other => other.key === part.key),
      )
      for (const part of both) expect(lookShows(stage!, part)).toBe(lookShows(coach!, part))
      // Each page draws its own small court.
      expect(stage!.layers.court).toBe(coach!.layers.map)
      for (const part of lookParts('annotation'))
        expect(lookShows(marking!, part)).toBe(lookShows(stage!, part))
    }
  })
  it('sets both passes, the layers and the marks at once', () => {
    const start = plain('stage')
    start.motion = {
      ...start.motion,
      view: 'figure',
      zoom: true,
      masks: true,
      replays: [],
    }
    start.layers = { ...start.layers, on: false, boxes: true, courtSize: 'large' }
    const audience = scenarioLook('轉播', 'stage', start)
    expect(shown(audience, 'stage')).toEqual([
      'court',
      'courtTurn',
      'names',
      'speed',
      'ball',
      'smooth',
      'ballHeight',
    ])
    expect(audience.motion).toMatchObject({ view: 'video', zoom: false, rate: 0.4 })
    expect(audience.layers).toMatchObject({ on: true, courtSize: 'large' })
    expect(lookReplays(audience, 'stage')).toEqual(['orbit'])
    const coach = scenarioLook('教練', 'stage', audience)
    expect(shown(coach, 'stage')).toEqual([
      'court',
      'courtTurn',
      'names',
      'speed',
      'ball',
      'skeleton',
      'projection',
      'smooth',
      'ballHeight',
    ])
    expect(lookReplays(coach, 'stage')).toEqual(['slow'])
    expect(lookChanges(audience, coach, 'stage')).toEqual([
      { key: 'skeleton', label: '骨架', on: true },
      { key: 'projection', label: '腳下位置', on: true },
      { key: 'replay', label: '重播：慢動作', on: true },
    ])
    expect(shown(scenarioLook('技術', 'stage', coach), 'stage')).toEqual(
      expect.arrayContaining(['lines', 'everyone', 'ballHeight', 'phase', 'group']),
    )
    for (const name of ['轉播', '教練', '技術'] as const)
      expect(shown(scenarioLook(name, 'stage', coach), 'stage')).not.toContain('maskCourt')
  })
  it('plays the chosen replays in one order, whichever was pressed first', () => {
    const look = withReplays(plain('stage'), ['figure', 'orbit'], 'stage')
    expect(lookReplays(look, 'stage')).toEqual(['orbit', 'figure'])
    expect(sameLook(look, withReplays(look, ['orbit', 'figure'], 'stage'))).toBe(true)
    expect(sameLook(look, withReplays(look, ['orbit'], 'stage'))).toBe(false)
    expect(lookReplays(withReplays(look, [], 'stage'), 'stage')).toEqual([])
    // The coach page has one.
    expect(lookReplays(withReplays(plain('coach'), ['slow'], 'coach'), 'coach')).toEqual(['slow'])
  })
  it('names a player before it names the whole team', () => {
    let look = toggleLook(plain('coach'), 'names', 'coach')
    look = toggleLook(look, 'allNames', 'coach')
    expect(look.layers).toMatchObject({ names: true, allNames: true })
    expect(toggleLook(look, 'names', 'coach').layers.allNames).toBe(false)
  })
})

describe('settings from before the scenarios', () => {
  it('finds the scenario of every old desk preset and keeps its switches', () => {
    const old = {
      關閉: [{}, '轉播'],
      對外: [{ lift: true, phase: true }, '轉播'],
      教練: [{ skeleton: true, projection: true }, '教練'],
      技術: [{ skeleton: true, projection: true, info: true, everyone: true }, '技術'],
    } as const
    for (const [change, name] of Object.values(old)) {
      const look = readLook(
        { layers: DEFAULT_LAYERS, motion: { ...motionDefaults, ...change } },
        'stage',
      )
      expect(nearestScenario(look, 'stage')).toBe(name)
      expect(isScenario(look, name, 'stage')).toBe(false)
      expect(look.motion).toMatchObject('info' in change ? { action: true, group: true } : change)
    }
  })
  it('reads the scenario a coach saved, and refuses anything else', () => {
    const text = JSON.stringify({
      layers: { ...DEFAULT_REPLAY_LAYERS, on: false, map: true },
      motion: { ...motionDefaults, replays: ['orbit'], skeleton: true, view: 'split' },
    })
    expect(savedLook(text, 'coach')).toMatchObject({
      layers: { on: true, map: true },
      motion: { skeleton: true, view: 'figure', replays: [], reprise: 'off' },
    })
    for (const bad of ['', 'null', '{}', '{"layers":{}}', '{"layers":{},"motion":3}'])
      expect(savedLook(bad, 'coach')).toBeNull()
  })
  it('never opts a coach in to automatic replay from an old stage setting', () => {
    expect(coachMotion({ ...motionDefaults, replays: ['orbit'] }).reprise).toBe('off')
    expect(coachMotion({ view: 'split', angle: 200 })).toMatchObject({ view: 'figure', angle: 180 })
  })
  it('gives every outline its own switch: the players never bring the floor along', () => {
    for (const scope of ['stage', 'annotation', 'coach'] as const) {
      const shown = toggleMotion(motionDefaults, 'masks')
      expect(shown).toMatchObject({
        masks: true,
        maskCourt: false,
        maskNet: false,
        maskBall: false,
      })
      expect(allowsMotionOption({ ...shown, view: 'follow' }, scope, 'maskNet')).toBe(false)
    }
  })
})

it('never paints source graphics on a cropped, synthetic or reprise image', () => {
  for (const view of ['video', 'window', 'follow', 'figure', 'split'] as const) {
    expect(showsOriginalView(view, true, true)).toBe(false)
    expect(showsOriginalView(view, false, false)).toBe(true)
    expect(showsOriginalView(view, true, false)).toBe(['video', 'window'].includes(view))
  }
})

it('says when a replay cannot come', () => {
  const scene = { kind: 'rally', rallyId: 'one' } as const
  expect(directorHighlight(scene, ['orbit'], 'completed', false)?.label).toBe('轉 3D')
  expect(directorHighlight(scene, ['slow'], 'completed', false)?.label).toBe('慢動作')
  expect(directorHighlight(scene, [], 'running', true)).toEqual({ label: '不重播', note: '' })
  expect(directorHighlight(scene, ['orbit'], 'completed', true)?.label).toBe('略過')
  expect(directorHighlight(scene, ['orbit'], 'running', false)?.label).toBe('待分析')
  expect(directorHighlight(scene, ['orbit'], 'failed', false)?.label).toBe('無分析')
  expect(directorHighlight({ kind: 'live' }, ['orbit'], undefined, false)).toBeNull()
})

it.each(['coach', 'stage'] as const)(
  'shows serve and attack speed in the coach preset on %s and honours manual changes',
  scope => {
    const coach = scenarioLook('教練', scope, plain(scope))
    expect(coach.layers.speed).toBe(true)
    const changed = toggleLook(coach, 'speed', scope)
    expect(changed.layers.speed).toBe(false)
    expect(scenarioLook('教練', scope, changed).layers.speed).toBe(true)
  },
)

it('shows one result alone, with what it is drawn on', () => {
  const look = soloLook(scenarioLook('技術', 'stage', plain('stage')), 'ballHeight', 'stage')
  expect(shown(look, 'stage')).toEqual(['court', 'ball', 'ballHeight'])
  expect(shown(soloLook(look, 'skeleton', 'stage'), 'stage')).toEqual(['skeleton'])
  expect(lookParts('stage').every(part => lookHints[part.key])).toBe(true)
})
