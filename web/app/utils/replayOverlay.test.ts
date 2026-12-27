import {
  ANALYSIS_BALL_FLAG,
  ANALYSIS_PLAYER_FLAG,
  type AnalysisFrameChunk,
} from '@volleyball-monitoring/contracts'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_REPLAY_LAYERS, type ReplayLayers } from '~/composables/useReplayLayers'
import { motionDefaults, type MotionFrame, type MotionOptions } from './motionLayers'
import { createReplayOverlay, replayVideoLayers, type ReplayOverlayScene } from './replayOverlay'
import type { ReplayTouch } from './replayTouches'

const off: ReplayLayers = {
  ...DEFAULT_REPLAY_LAYERS,
  on: true,
  lines: false,
  ball: false,
  names: false,
  allNames: false,
  boxes: false,
  actions: false,
  speed: false,
  map: false,
}
const hit: ReplayTouch = {
  trackId: 0,
  frame: 1,
  seconds: 1 / 30,
  id: 'hit',
  index: 0,
  group: 'attack',
  label: '殺球',
  result: null,
  landing: false,
  person: { jersey: '2', name: '林' },
  side: 'left',
  ball: { x: 0.45, y: 0.28 },
  kmh: 84,
}

function clip() {
  const players = Array.from({ length: 6 }, (_, i) => i % 2)
  return {
    analysisId: 'run',
    startFrameIndex: 0n,
    frameCount: 3,
    frameOffsets: [0, 2, 4, 6],
    trackIds: players,
    playerFlags: players.map(
      () => ANALYSIS_PLAYER_FLAG.frameBBox | ANALYSIS_PLAYER_FLAG.courtPosition,
    ),
    courtPositions: players.map(id => ({ x: 0.2 + id * 0.6, y: 0.55 })),
    frameBboxes: players.map(id => ({
      x1: 15000 + 30000 * id,
      x2: 19000 + 30000 * id,
      y1: 24000,
      y2: 37000,
    })),
    ballFlags: [1, 1, 1].map(() => ANALYSIS_BALL_FLAG.framePosition),
    ballFramePositions: [20000, 20500, 21000].map(x => ({ x, y: 16000 })),
    courtKeypointFrameOffsets: [0, 2, 4, 6],
    courtKeypointIds: players,
    courtKeypointConfidences: players.map(() => 220),
    courtKeypointPositions: [8000, 23000, 8200, 23000, 8000, 23000].map(x => ({ x, y: 40000 })),
  } as AnalysisFrameChunk
}

function draw(
  layers: Partial<ReplayLayers>,
  changes: Partial<ReplayOverlayScene> = {},
  paint = createReplayOverlay(),
) {
  const noop = () => undefined
  const canvas = {
    save: noop,
    restore: noop,
    scale: noop,
    clip: noop,
    rect: noop,
    beginPath: noop,
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: noop,
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 8 }),
  }
  paint(canvas as unknown as CanvasRenderingContext2D, {
    chunks: [clip()],
    frame: 1,
    fps: 30,
    layers: { ...off, ...layers },
    touches: [hit],
    sides: new Map([
      [0, 'left'],
      [1, 'right'],
    ]),
    named: new Map([[1, { name: '黃', jersey: '7' }]]),
    width: 1500,
    height: 844,
    colors: { left: '#00cc88', right: '#ffffff' },
    ...changes,
  })
  return { ...canvas, text: canvas.fillText.mock.calls.map(([text]) => text) }
}

describe('coach replay overlay controls', () => {
  it('honours the master switch and leaves no implicit hitter box when individual layers are off', () => {
    for (const layers of [
      { ...DEFAULT_REPLAY_LAYERS, lines: true, boxes: true, map: true, on: false },
      off,
    ]) {
      const c = draw(layers)
      expect(c.stroke).not.toHaveBeenCalled()
      expect(c.fillRect).not.toHaveBeenCalled()
      expect(c.text).toEqual([])
    }
  })
  it('draws stabilized court landmarks alone', () => {
    const c = draw({ lines: true })
    expect(c.arc).toHaveBeenCalledTimes(2)
    expect(c.arc.mock.calls[0]?.[0]).toBeLessThan((8100 / 65535) * 1500)
    expect(c.text).toEqual([])
  })
  it('keeps the ball trail, contact ring and event text separate', () => {
    const ball = draw({ ball: true })
    expect(ball.arc).toHaveBeenCalledTimes(1)
    expect(ball.lineTo).toHaveBeenCalledOnce()
    expect(ball.text).toEqual([])
    const event = draw({ actions: true })
    expect(event.arc).toHaveBeenCalledTimes(1)
    expect(event.lineTo).not.toHaveBeenCalled()
    expect(event.text).toEqual(['殺球'])
  })
  it('shows names for the hitter or all identified players without requiring boxes', () => {
    const own = draw({ names: true })
    expect(own.text).toEqual(['2', '林'])
    expect(own.stroke).not.toHaveBeenCalled()
    expect(draw({ names: true, boxes: true }).text).toEqual(['2', '林'])
    expect(draw({ names: true, allNames: true }).text.sort()).toEqual(['2', '林', '7', '黃'].sort())
    const boxes = draw({ boxes: true, allNames: true })
    expect(boxes.text).toEqual([])
    expect(boxes.stroke).toHaveBeenCalledTimes(4)
  })
  it('can place a name and event beside the ball when a box has not arrived yet', () => {
    expect(draw({ names: true, actions: true }, { chunks: [] }).text).toEqual(['2', '林', '殺球'])
    expect(
      draw(
        { actions: true },
        { chunks: [], touches: [{ ...hit, trackId: null, landing: true, label: '落點' }] },
      ).text,
    ).toEqual(['落點'])
  })
  it('only displays available speeds after contact and keeps them readable through a quick return', () => {
    const speed = { speed: true }
    expect(draw(speed, { frame: 0 }).text).toEqual([])
    expect(
      draw(speed, { frame: 2, touches: [hit, { ...hit, frame: 2, kmh: null, group: 'receive' }] })
        .text,
    ).toEqual(['約 84 km/h'])
    expect(draw(speed, { frame: 48 }).text).toEqual([])
    expect(draw(speed, { touches: [{ ...hit, kmh: null }] }).text).toEqual([])
    expect(draw({ ...speed, actions: true }).text).toEqual(['約 84 km/h', '殺球'])
  })
  it('draws the corner player map independently and redraws a paused frame when the chunk arrives', () => {
    const map = draw({ map: true })
    expect(map.strokeRect).toHaveBeenCalledOnce()
    expect(map.arc).toHaveBeenCalledTimes(2)
    const paint = createReplayOverlay()
    const chunk = clip()
    expect(draw({ boxes: true }, { chunks: [chunk] }, paint).stroke).toHaveBeenCalled()
    expect(draw({ boxes: true }, { chunks: [] }, paint).stroke).not.toHaveBeenCalled()
    expect(draw({ boxes: true }, { chunks: [chunk] }, paint).stroke).toHaveBeenCalled()
  })
})

describe('sharing the original picture with the motion overlay', () => {
  const layers = { ...off, allNames: true, names: true, actions: true, boxes: true }
  const frames: MotionFrame[] = Array.from({ length: 3 }, () => ({
    people: [0, 1].map(id => ({
      id,
      sourceId: id + 1,
      box: [10 + id * 20, 10, 20 + id * 20, 40],
      uv: [],
      xyz: null,
      ground: null,
      foot: null,
      height: null,
      airborne: false,
      action: '',
      body: '',
      detail: '',
      skill: '',
      prob: 1,
    })),
    ball: null,
    group: null,
    phase: null,
  }))
  const view = (options: Partial<MotionOptions>, focus?: number) =>
    replayVideoLayers(layers, { ...motionDefaults, ...options }, frames, focus)
  it('suppresses the corner map only in the inset view, without changing saved switches', () => {
    const original = { ...off, map: true }
    const inset = replayVideoLayers(original, { ...motionDefaults, view: 'window' }, frames)
    expect(draw(inset).strokeRect).not.toHaveBeenCalled()
    expect(
      draw(replayVideoLayers(original, motionDefaults, frames)).strokeRect,
    ).toHaveBeenCalledOnce()
    expect(original.map).toBe(true)
  })
  it.each(['trackIds', 'action', 'lift', 'body', 'groundXY', 'confidence'] as const)(
    'keeps the other players and contact ring when the hitter has a motion label for %s',
    key => {
      const options = view({ [key]: true })
      const picture = draw(options)
      expect(picture.text).toEqual(['7', '黃'])
      expect(picture.arc).toHaveBeenCalledOnce()
      expect(draw(options, { chunks: [] }).text).toEqual([])
      expect(draw(options, { frame: 3, chunks: [] }).text).toEqual(['2', '林', '殺球'])
    },
  )
  it('shares boxes independently of labels and honours a locked track even in everyone mode', () => {
    const onlyBox = draw(view({ motionBoxes: true }))
    expect(onlyBox.stroke).toHaveBeenCalledTimes(3)
    expect(onlyBox.text).toContain('林')
    const all = draw(view({ motionBoxes: true, action: true, everyone: true }))
    expect(all.stroke).toHaveBeenCalledOnce()
    expect(all.text).toEqual([])
    const detailed = draw(view({ confidence: true, lift: true, everyone: true }))
    expect(detailed.text).toEqual(['7', '黃'])
    const locked = draw(view({ action: true, everyone: true }, 1))
    expect(locked.text).toEqual(['2', '林', '殺球'])
    expect(draw(view({ skeleton: true })).text).toEqual(draw(layers).text)
  })
})
