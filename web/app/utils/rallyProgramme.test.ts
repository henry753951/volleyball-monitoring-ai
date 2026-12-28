import { expect, it } from 'vitest'
import { rallyProgramme } from './rallyProgramme'
import type { RallyStory } from './rallyStory'

const hit = (action: string, at: number, team: string, player: string | null) =>
  ({
    action_key: action,
    anchor_time_us: String(at * 1e6),
    team_id: team,
    roster_entry_id: player,
  }) as never
const programme = (hits: never[], winning: never | null, second: string | null = '放大＋3D') =>
  rallyProgramme({
    story: { seconds: 9.6 } as RallyStory,
    hits,
    winning,
    person: id => ({ jersey: id, name: `N${id}` }),
    first: '原片',
    second,
    after: 'next',
  })

it('shows the spike and the block that answers it as one replay', () => {
  const spike = hit('spike', 5, 'a', '8')
  const steps = programme([spike, hit('block', 5.3, 'b', '9'), hit('receive', 6, 'a', '4')], spike)
  expect(steps.map(step => step.kind)).toEqual(['film', 'close', 'point', 'after'])
  expect(steps[1]!.people.map(person => person.action + person.jersey)).toEqual(['殺球8', '攔網9'])
})

it('goes straight on when nothing is replayed', () => {
  expect(programme([], null).map(step => step.title)).toEqual(['原片', '下一球'])
  const spike = hit('spike', 5, 'a', null)
  expect(programme([spike], spike, null)).toHaveLength(2)
})
