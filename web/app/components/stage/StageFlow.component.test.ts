import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import StageJump from './StageJump.vue'
import StageFlow from './StageFlow.vue'

function match(points: string): CoachMatchState['match'] {
  const score = { h: 0, a: 0 }
  const rallies = [...points].map((team, index) => {
    score[team as 'h' | 'a'] += 1
    return {
      id: `r${index}`,
      display_set_number: 1,
      display_ordinal: index + 1,
      scoring_team_id: team,
      left_score_after: score.h,
      right_score_after: score.a,
      submission: { left_team_id: 'h', right_team_id: 'a', contact_count: 3 },
    }
  })
  const teams = [
    { id: 'h', name: 'Japan' },
    { id: 'a', name: 'Germany' },
  ]
  return { id: 'm', teams, rallies, sets: [] } as unknown as CoachMatchState['match']
}

it('writes a run on the slope where it happened, and the score at the end of the lines', () => {
  const view = mount(StageFlow, {
    props: { match: match('ahahhhhha'), analytics: null, setNumber: 1, still: true },
    global: {
      components: { StageJump },
      stubs: { StageFit: { props: ['text'], template: '<span>{{ text }}</span>' } },
    },
  })
  expect(view.get('.run__word').text()).toBe('連得 5 分1：2 → 6：2')
  expect(view.get('.gap__word').text()).toBe('最大領先 4 分')
  expect(view.findAll('.end').map(end => end.text())).toEqual(['Japan6', 'Germany3'])
  // Whoever won more points stands higher.
  const heights = view.findAll('.end').map(end => parseFloat(end.attributes('style')!.slice(5)))
  expect(heights[0]).toBeLessThan(heights[1]!)
})
