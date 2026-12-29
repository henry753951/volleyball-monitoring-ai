import { expect, it } from 'vitest'
import { createCatchUp } from './stageCatchUp'

it('takes the copy of the last visit for what it is, and the first answer as known', () => {
  const catchUp = createCatchUp(1_000_000)
  expect(catchUp(null)).toBe(0)
  expect(catchUp(400_000)).toBe(0)
  expect(catchUp(1_002_000)).toBe(1)
  expect(catchUp(1_004_000)).toBe(1)
})

it('takes the first answer after a long loss of the line as known again', () => {
  const catchUp = createCatchUp(0)
  expect(catchUp(1_000)).toBe(1)
  expect(catchUp(31_000)).toBe(1)
  expect(catchUp(200_000)).toBe(2)
  expect(catchUp(202_000)).toBe(2)
})
