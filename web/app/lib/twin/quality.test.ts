import { expect, it } from 'vitest'
import { createPace, firstStep, STEPS } from './quality'

const run = (pace: ReturnType<typeof createPace>, ms: number, looks: number) => {
  for (let i = 0; i < looks * 40; i++) pace.add(ms)
}

it('starts from what the device is', () => {
  expect(firstStep({ phone: false, cores: 16, memory: 8 })).toBe(0)
  expect(firstStep({ phone: false, cores: 4, memory: 8 })).toBe(2)
  expect(firstStep({ phone: true, cores: 8, memory: 8 })).toBe(3)
  expect(firstStep({ phone: true, cores: 4, memory: 2 })).toBe(4)
})

it('never gets better in one thing while it saves in another', () => {
  STEPS.slice(1).forEach((step, i) => {
    const before = STEPS[i]!
    for (const key of ['sharp', 'shadow', 'crowd'] as const)
      expect(step[key]).toBeLessThanOrEqual(before[key])
    expect(Number(step.mirror)).toBeLessThanOrEqual(Number(before.mirror))
  })
})

it('empties the seats first and keeps the picture sharp for longest', () => {
  const first = (changed: (step: (typeof STEPS)[number]) => boolean) => STEPS.findIndex(changed)
  const seats = first(step => step.crowd < 1)
  const mirror = first(step => !step.mirror)
  const sharp = first(step => step.sharp < 1)
  expect(seats).toBe(1)
  expect(mirror).toBeGreaterThan(seats)
  expect(sharp).toBeGreaterThan(first(step => step.shadow === 0))
})

it('gives way while the screen is slow and comes back when it is smooth again', () => {
  const pace = createPace(0)
  run(pace, 33, 2)
  expect(pace.step).toBe(2)
  run(pace, 16.7, 5)
  expect(pace.step).toBe(2)
  run(pace, 16.7, 1)
  expect(pace.step).toBe(1)
})

it('waits longer each time a better step was too much', () => {
  const pace = createPace(2)
  run(pace, 16.7, 6)
  expect(pace.step).toBe(1)
  run(pace, 33, 1)
  expect(pace.step).toBe(2)
  run(pace, 16.7, 11)
  expect(pace.step).toBe(2)
  run(pace, 16.7, 1)
  expect(pace.step).toBe(1)
})

it('takes no notice of pauses, and has a last step', () => {
  const pace = createPace(0)
  run(pace, 900, 5)
  expect(pace.step).toBe(0)
  run(pace, 60, 30)
  expect(pace.step).toBe(STEPS.length - 1)
})
