import { expect, it, vi } from 'vitest'
import { callPeople, castFor, people } from './cast'

it('lets the same person play the same number of a team, and others the other numbers', () => {
  const team = Array.from({ length: 12 }, (_, number) => castFor(number + 1, '#d8323f', 12))
  expect(new Set(team).size).toBe(12)
  expect(castFor(7, '#d8323f', 12)).toBe(castFor(7, '#d8323f', 12))
  expect(castFor(-3, '#d8323f', 12)).toBeGreaterThanOrEqual(0)
})
it('goes on without people when their files are missing', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
  expect(people()).toBeUndefined()
  await callPeople()
  expect(people()).toBeNull()
  vi.unstubAllGlobals()
})
