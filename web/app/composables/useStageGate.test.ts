import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStageGate } from './useStageGate'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('goes on only when the last movement has ended', async () => {
  const gate = createStageGate()
  let score = true
  let ball = true
  gate.moving.add(() => score)
  gate.moving.add(() => ball)
  const done = vi.fn()
  void gate.settled().then(done)
  await vi.advanceTimersByTimeAsync(2_000)
  score = false
  await vi.advanceTimersByTimeAsync(2_000)
  expect(done).not.toHaveBeenCalled()
  ball = false
  await vi.advanceTimersByTimeAsync(500)
  expect(done).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(400)
  expect(done).toHaveBeenCalledWith(true)
})

it('waits as long as the director has stopped the picture', async () => {
  const gate = createStageGate()
  let stopped = true
  const done = vi.fn()
  void gate.settled(undefined, () => stopped).then(done)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(done).not.toHaveBeenCalled()
  stopped = false
  await vi.advanceTimersByTimeAsync(1_500)
  expect(done).toHaveBeenCalledWith(true)
})

it('gives up when somebody has moved on, and never waits for ever', async () => {
  const gate = createStageGate()
  gate.moving.add(() => true)
  const [left, stuck] = [vi.fn(), vi.fn()]
  void gate.settled(() => false).then(left)
  void gate.settled().then(stuck)
  await vi.advanceTimersByTimeAsync(400)
  expect(left).toHaveBeenCalledWith(false)
  await vi.advanceTimersByTimeAsync(13_000)
  expect(stuck).toHaveBeenCalledWith(true)
})
