import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { DistributionScene } from '~/utils/stage/stageDistribution'
import type { DirectorBoard } from '~/utils/director/directorScenes'
import type { StageScene } from '~/lib/stage/stageLink'
import StageScoutStories from './StageScoutStories.vue'
import DirectorBoards from '../director/DirectorBoards.vue'

const match = {
  id: 'm',
  teams: [
    { id: 'h', name: '主隊' },
    { id: 'a', name: '客隊' },
  ],
} as CoachMatchState['match']
const analytics = {
  match: { id: 'm' },
  players: [
    { team_id: 'h', roster_entry_id: 'p1', name: '舉球員', jersey_number: '2' },
    { team_id: 'h', roster_entry_id: 'p2', name: '攻擊手', jersey_number: '15' },
  ],
} as CoachMatchAnalytics
const scene: DistributionScene = {
  kind: 'distribution',
  home: {
    team: 'h',
    total: 8,
    known: 5,
    manual: 3,
    first: { setter: 'p1', target: 'p2', choices: 5, count: 5, manual: 3 },
    second: null,
    third: null,
    fourth: null,
  },
  away: {
    team: 'a',
    total: 3,
    known: 0,
    manual: 0,
    first: null,
    second: null,
    third: null,
    fourth: null,
  },
}

afterEach(() => vi.unstubAllGlobals())
describe('stage distribution picture', () => {
  it('shows the pass direction, denominator and unknown side without free text', async () => {
    const view = mount(StageScoutStories, {
      props: { match, scene, analytics, still: true },
      global: { stubs: { StageFit: { props: ['text'], template: '<span>{{ text }}</span>' } } },
    })
    expect(view.get('.home h2').text()).toContain('舉球配對 5 次')
    expect(view.get('.home .share span').text()).toContain('5 / 5 次')
    expect(view.findAll('.home .ball')).toHaveLength(1)
    expect(view.get('.home .row').text()).toContain('2舉球員')
    expect(view.get('.home .row').text()).toContain('15攻擊手')
    expect(view.get('.home .row').text()).toContain('100%')
    expect(view.text()).not.toMatch(/人工|推測|已知/)
    expect(view.get('.away .empty').text()).toContain('尚無舉球配對')
    await view.setProps({ analytics: null })
    expect(view.find('.row').exists()).toBe(false)
    expect(view.text()).not.toContain('p1')
    view.unmount()
  })
  it('uses the same tenth board on the phone and keeps unavailable data disabled', async () => {
    vi.stubGlobal('computed', computed)
    const next = shallowRef<StageScene>({ kind: 'card' })
    const pick = vi.fn((scene: StageScene) => {
      next.value = scene
    })
    const desk = {
      pick,
      next,
      air: shallowRef(null),
      cueState: (s: StageScene) => ({ next: next.value.kind === s.kind, air: false }),
    } as unknown as DirectorDesk
    const boards: DirectorBoard[] = Array.from({ length: 9 }, (_, i) => ({
      label: String(i),
      scene: { kind: 'live' },
      detail: '其他畫面',
    }))
    boards.push({ label: '舉球分配', detail: '已知五次', scene })
    const view = mount(DirectorBoards, {
      props: { match, analytics, desk, boards, compact: true },
      global: { stubs: { StageProgram: true, StageFootage: true } },
    })
    const button = view.get('button[aria-keyshortcuts="0"]')
    expect(button.attributes('title')).toBe('已知五次')
    await button.trigger('click')
    expect(pick).toHaveBeenCalledWith(scene)
    expect(button.classes()).toContain('next')
    await view.setProps({ boards: boards.map(b => ({ ...b, empty: true })) })
    await button.trigger('click')
    expect(pick).toHaveBeenCalledOnce()
    view.unmount()
  })
})
