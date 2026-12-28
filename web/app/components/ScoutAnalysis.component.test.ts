import { mount } from '@vue/test-utils'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { scoutingRows } from '~/utils/scouting'
import ScoutAnalysis from './ScoutAnalysis.vue'
import ScoutDistribution from './ScoutDistribution.vue'
import ScoutFlow from './ScoutFlow.vue'
import UiTabs from './ui/Tabs.vue'
afterEach(() => vi.unstubAllGlobals())
it('intersects role filters, separates a missing set from an unidentified setter, and resets on team change', async () => {
  const match = {
    id: 'm',
    teams: [
      { id: 't', name: '主隊' },
      { id: 'v', name: '客隊' },
    ],
  } as CoachMatchState['match']
  const analytics = {
    match,
    teams: match.teams,
    players: ['a', 'b', 'c', 'd'].map((id, i) => ({
      roster_entry_id: id,
      team_id: 't',
      jersey_number: String(i + 1),
    })),
    rallies: Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      set_number: 1,
      ordinal: i + 1,
    })),
  } as unknown as CoachMatchAnalytics
  const rows = scoutingRows(analytics, {
    0: { teamId: 't', receiverId: 'a', setterId: 'b', attackerId: 'c' },
    1: { teamId: 't', receiverId: 'a', setterId: 'c', attackerId: 'd' },
    2: { teamId: 't', receiverId: 'a', hasSet: false, attackerId: 'd' },
    3: { teamId: 't', receiverId: 'c', hasSet: true, attackerId: 'd' },
    4: { teamId: 'v', hasReception: true, hasSet: false },
  })
  for (const [name, value] of Object.entries({
    ref,
    shallowRef,
    useTemplateRef,
    computed,
    watch,
    nextTick,
    useRoute: () => ({ query: {} }),
    useScouting: () => ({ rows: ref(rows) }),
  }))
    vi.stubGlobal(name, value)
  const view = mount(ScoutAnalysis, {
    props: { match, analytics },
    global: {
      components: { UiTabs, ScoutFlow, ScoutDistribution },
      stubs: {
        ScoutBreakdown: true,
        ScoutRecord: true,
        UiSkeleton: true,
        UiIconButton: true,
        UiState: true,
      },
    },
  })
  const log = () => view.findAll('button.record')
  expect(log()).toHaveLength(4)
  await view.get('[aria-label="接發 1 號 3 次"]').trigger('click')
  expect(log()).toHaveLength(3)
  await view.get('[aria-label="攻擊 4 號 2 次"]').trigger('click')
  expect(log()).toHaveLength(2)
  await view.findAll('.chips button').at(-1)!.trigger('click')
  await view.get('.advanced').trigger('click')
  await view.get('select[aria-label="舉球的人"]').setValue('null')
  expect(log()).toHaveLength(1)
  expect(log()[0]!.text()).toContain('第 4 球')
  expect(view.find('select[aria-label="攻擊的人"]').exists()).toBe(true)
  // Nobody wrote down a target, so there is nothing to choose.
  expect(view.find('select[aria-label="舉給誰"]').exists()).toBe(false)
  await view.findAll('.teams button')[1]!.trigger('click')
  expect(view.find('.chips').exists()).toBe(false)
  expect(log()).toHaveLength(1)
  expect(log()[0]!.text()).toContain('第 5 球')
  view.unmount()
})
