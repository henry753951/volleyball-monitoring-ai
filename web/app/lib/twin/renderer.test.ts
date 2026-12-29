import { afterEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { MotionMedia, MotionPerson } from '~/utils/replay/motionLayers'
import { broadcast, canOrbit, courtView } from './renderer'

const gpu = vi.hoisted(() => ({ resize: vi.fn(), team: vi.fn(), lost: false }))
vi.mock('three', async importOriginal => {
  const real = await importOriginal<typeof import('three')>()
  return {
    ...real,
    WebGLRenderer: class {
      canvas: HTMLCanvasElement
      shadowMap = { enabled: false }
      constructor({ canvas }: { canvas: HTMLCanvasElement }) {
        this.canvas = canvas
      }
      getContext() {
        return { isContextLost: () => gpu.lost }
      }
      render() {}
      setSize(w: number, h: number) {
        gpu.resize(w, h)
        this.canvas.width = w
        this.canvas.height = h
      }
    },
  }
})
vi.mock('./court', () => ({
  createCourt: () => ({
    group: new T.Group(),
    update: vi.fn(),
    set: vi.fn(),
    reflect: vi.fn(),
    write: vi.fn(),
  }),
}))
vi.mock('./ball', () => ({
  matchBall: () => ({ group: new T.Group(), mesh: new T.Mesh(), draw: vi.fn() }),
}))
vi.mock('./squad', () => ({ squad: () => ({ group: new T.Group(), draw: gpu.team }) }))
afterEach(() => {
  vi.restoreAllMocks()
  gpu.lost = false
})

const hit = { frame: 0, trackId: 5, group: 'attack' }
function player(id: number | null, x: number, sourceId: number): MotionPerson {
  const xyz = Array.from({ length: 17 }, () => [x, 3, 1.4])
  return {
    id,
    sourceId,
    xyz,
    ground: [x, 3, 0],
    uv: xyz.map(() => [450, 350]),
    box: [50 * x, 300, 50 * x + 90, 500],
    foot: null,
    height: 0,
    action: '',
    airborne: false,
    detail: '',
    body: '',
    skill: '',
    prob: 1,
  }
}
function media(people: MotionPerson[] = [player(5, 7, 1)]): MotionMedia {
  return {
    runId: 'run',
    sha256: 'sha',
    version: 1,
    width: 1920,
    height: 1080,
    frames: [{ ball: [7, 3, 1.61], phase: null, group: null, people }],
  }
}
function court(): AnalysisFrameChunk {
  const source = new T.PerspectiveCamera(34, 16 / 9, 0.1, 150)
  source.position.set(9.6, 5, 27)
  source.lookAt(9, 3.9, 4.5)
  source.updateMatrixWorld()
  const points = [0, 6, 9, 12, 18, 18, 12, 9, 6, 0].map((x, i) => {
    const p = new T.Vector3(x, 0, i < 5 ? 0 : 9).project(source)
    return { x: ((1 + p.x) * 65535) / 2, y: ((1 - p.y) * 65535) / 2 }
  })
  return {
    frameCount: 1,
    startFrameIndex: 0n,
    courtKeypointFrameOffsets: [0, 10],
    courtKeypointIds: points.map((_, i) => i),
    courtKeypointConfidences: points.map(() => 255),
    courtKeypointPositions: points,
  } as AnalysisFrameChunk
}
it('plays through instead of freezing without an aligned camera, nearby ball or usable WebGL', () => {
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({} as WebGL2RenderingContext)
  const input = media(),
    chunk = court()
  expect(canOrbit(input, hit, chunk, true)).toBe(false)
  expect(canOrbit(input, hit, null, false)).toBe(false)
  expect(canOrbit(input, { ...hit, trackId: 7 }, chunk, false)).toBe(false)
  expect(canOrbit(media(), hit, { ...chunk, courtKeypointFrameOffsets: [0, 0] }, false)).toBe(false)
  const far = media()
  far.frames[0]!.ball = [14, 2, 0]
  expect(canOrbit(far, hit, chunk, false)).toBe(false)
  far.frames[0]!.ball = null
  expect(canOrbit(far, hit, chunk, false)).toBe(false)
  expect(context).not.toHaveBeenCalled()
  expect(canOrbit(input, hit, chunk, false)).toBe(true)
  gpu.lost = true
  expect(canOrbit(input, hit, chunk, false)).toBe(false)
})
it('does not resize backbuffers when the programme and tactical rail alternate', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as WebGL2RenderingContext)
  const ctx = {
    save: vi.fn(),
    scale: vi.fn(),
    restore: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  const input = media([
    player(null, 7, 2),
    player(null, 11, 3),
    player(5, 7, 1),
    player(null, 12, 3),
  ])
  const camera = { turn: 0, height: 18, distance: 24, screenX: 180, screenY: 125, light: 1 }
  for (let i = 0; i < 5; i++) {
    expect(
      broadcast(ctx, 1920, 1080, input, 0, 0, [], undefined, 0, true, false, false),
    ).toBeTruthy()
    expect(gpu.team.mock.lastCall?.[0]).toMatchObject([
      { trackId: 5 },
      { trackId: null, observed: { sourceId: 3 } },
    ])
    expect(courtView(ctx, 360, 240, camera, [], input.frames, 0, [], null)).toBe(true)
  }
  expect(gpu.resize.mock.calls).toEqual([
    [896, 504],
    [450, 300],
  ])
  expect(
    broadcast(
      ctx,
      1920,
      1080,
      media([player(null, 7, 1)]),
      0,
      0,
      [],
      undefined,
      0,
      false,
      false,
      false,
    ),
  ).toBeTruthy()
})

it('renders a floating window at display resolution and interpolates the squad before posing', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as WebGL2RenderingContext)
  const ctx = {
    save: vi.fn(),
    scale: vi.fn(),
    restore: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  const input = media()
  input.frames.push(media([player(5, 7.2, 1)]).frames[0]!)
  expect(broadcast(ctx, 360, 203, input, 0, 0.5, [], undefined, 0, true, false, true)).toBeTruthy()
  expect(gpu.resize).toHaveBeenLastCalledWith(360, 203)
  const p = gpu.team.mock.lastCall?.[0][0]
  expect(p.x).toBeCloseTo(-1.9)
  expect(p.sampled.ground[0]).toBeCloseTo(7.1)
  const camera = { turn: 0, height: 18, distance: 24, screenX: 180, screenY: 125, light: 1 }
  const players = [{ trackId: 5, color: '#00ffff', x: -2.2, y: 1.1 }]
  expect(courtView(ctx, 360, 240, camera, players, input.frames, 0, [], null, 'rail', 0.5)).toBe(
    true,
  )
  const rail = gpu.team.mock.lastCall?.[0][0]
  expect(rail.x).toBe(-2.2)
  expect(rail.sampled.ground[0]).toBeCloseTo(7.1)
})
