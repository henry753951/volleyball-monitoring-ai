import { expect, it } from 'vitest'
import { serversByOrder, type ServedRally } from '../src/domain/serve-order.js'

const rally = (teamId: string | null, playerId: string | null = null, byHand = false) =>
  ({ setNumber: 1, teamId, playerId, byHand }) satisfies ServedRally
/** Both teams serve once each, turn after turn. */
const turns = (count: number) => Array.from({ length: count }, (_, at) => rally(at % 2 ? 'b' : 'a'))

it('names every serve of one turn', () => {
  const found = serversByOrder([rally('a'), rally('a', 'p8', true), rally('a'), rally('b')])
  expect([...found]).toEqual([
    [0, 'p8'],
    [2, 'p8'],
  ])
})

it('comes back to the same player after six turns of the team', () => {
  const rallies = turns(26)
  rallies[2] = rally('a', 'p8', true)
  expect([...serversByOrder(rallies)]).toEqual([[14, 'p8']])
})

it('believes a person more than what was read', () => {
  const found = serversByOrder([rally('a', 'p5'), rally('a', 'p8', true), rally('a')])
  expect(found.get(2)).toBe('p8')
})

it('says nothing where the names do not fit the order', () => {
  expect(serversByOrder([rally('a', 'p5'), rally('a', 'p8'), rally('a')]).size).toBe(0)
  const rallies = turns(26)
  rallies[2] = rally('a', 'p8')
  rallies[4] = rally('a', 'p8')
  expect(serversByOrder(rallies).size).toBe(0)
})

it('does not count turns across a rally whose serve was not seen', () => {
  const rallies = turns(26)
  rallies[2] = rally('a', 'p8', true)
  rallies[7] = rally(null)
  expect(serversByOrder(rallies).size).toBe(0)
})
