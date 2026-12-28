import { expect, it } from 'vitest'
import { programmePeople } from './rallyProgramme'

const hit = (action: string, at: number, team: string, player: string | null) =>
  ({
    action_key: action,
    anchor_time_us: String(at * 1e6),
    team_id: team,
    roster_entry_id: player,
  }) as never
const people = (hits: never[], winning: never | null) =>
  programmePeople(hits, winning, id => ({ jersey: id, name: `N${id}` })).map(
    person => person.action + (person.jersey ?? ''),
  )

it('shows the spike and the block that answers it as one replay, whoever won', () => {
  const spike = hit('spike', 5, 'a', '8')
  const block = hit('block', 5.3, 'b', '9')
  expect(people([spike, block, hit('receive', 6, 'a', '4')], spike)).toEqual(['殺球8', '攔網9'])
  expect(people([spike, block], block)).toEqual(['殺球8', '攔網9'])
})

it('shows one person, or nobody when the point has no deciding hit', () => {
  expect(people([hit('serve', 1, 'a', null)], hit('serve', 1, 'a', null))).toEqual(['發球'])
  expect(people([], null)).toEqual([])
})
