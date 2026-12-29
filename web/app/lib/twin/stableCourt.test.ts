import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { expect, it, vi } from 'vitest'
import { drawFoundCourt } from '~/utils/stage/stageOverlay'
import { stableCourt } from './stableCourt'

function court(frames: [id: number, x: number, confidence?: number][][]) {
  const rows = frames.flat()
  const offsets = [0]
  for (const frame of frames) offsets.push(offsets.at(-1)! + frame.length)
  return {
    startFrameIndex: 360n,
    frameCount: frames.length,
    courtKeypointFrameOffsets: offsets,
    courtKeypointIds: rows.map(([id]) => id),
    courtKeypointPositions: rows.map(([, x]) => ({ x, y: 40_000 })),
    courtKeypointConfidences: rows.map(([, , confidence]) => confidence ?? 200),
  } as AnalysisFrameChunk
}

it('stabilizes a noisy corner by id without changing any source positions', () => {
  const chunk = court([
    [
      [1, 9000],
      [0, 2000],
    ],
    [[0, 2000]],
    [
      [0, 2200],
      [1, 9000],
    ],
    [
      [1, 9000],
      [0, 2000],
    ],
    [
      [0, 2000],
      [1, 9000],
    ],
  ])
  const before = structuredClone(chunk)
  const stable = stableCourt(chunk, 2)
  expect(stable.get(0)?.x).toBeLessThan(2040)
  expect(stable.get(1)?.x).toBeCloseTo(9000)
  expect(chunk).toEqual(before)
})

it('preserves a constant pan including the edges of a chunk', () => {
  const chunk = court(Array.from({ length: 12 }, (_, i) => [[7, 1000 + 50 * i]]))
  for (const i of [0, 1, 5, 11]) expect(stableCourt(chunk, i).get(7)?.x).toBeCloseTo(1000 + 50 * i)
  expect(stableCourt(chunk, -1).size).toBe(0)
  expect(stableCourt(chunk, 12).size).toBe(0)
})

it('does not invent landmarks or average across a cut, a missing frame or poor confidence', () => {
  const chunk = court([
    [[0, 1000]],
    [[0, 1500, 63]],
    [[0, 9900]],
    [[0, 16000]],
    [[0, 16000]],
    [[0, 16000]],
  ])
  expect(stableCourt(chunk, 1).size).toBe(0)
  expect(stableCourt(chunk, 2).get(0)?.x).toBe(9900)
  expect(stableCourt(chunk, 3).get(0)?.x).toBeCloseTo(16000)
  const poor = court([[[0, 950, 80]], [[0, 1000]], [[0, 950, 80]]])
  expect(stableCourt(poor, 1).get(0)?.x).toBe(1000)
})

it('uses no observation beyond five frames and stays in the image coordinate range', () => {
  const chunk = court(
    Array.from({ length: 13 }, (_, i) => [[0, i === 0 || i === 12 ? 65100 : 65535]]),
  )
  const point = stableCourt(chunk, 6).get(0)!
  expect(point.x).toBeCloseTo(65535)
  expect(point.x).toBeLessThanOrEqual(65535)
})

it('draws the exact observation by default and only stabilizes the stage on request', () => {
  const chunk = court([[[0, 2000]], [[0, 2200]], [[0, 2000]]])
  const arc = vi.fn()
  const noop = () => undefined
  const context = {
    arc,
    beginPath: noop,
    save: noop,
    moveTo: noop,
    stroke: noop,
    fill: noop,
    restore: noop,
  } as unknown as CanvasRenderingContext2D
  const rect = { x: 0, y: 0, width: 65535, height: 65535 }
  const colors = { left: '#aaa', right: '#bbb' }
  drawFoundCourt(context, [chunk], 361, rect, colors)
  drawFoundCourt(context, [chunk], 361, rect, colors, true)
  expect(arc.mock.calls[0]?.[0]).toBeCloseTo(2200)
  expect(arc.mock.calls[1]?.[0]).toBeLessThan(2100)
})
