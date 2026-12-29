import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { othersOf, type DistributionScene } from '~/utils/stage/stageDistribution'
import type { DirectorBoard } from '~/utils/director/directorScenes'
import type { StageScene } from '~/lib/stage/stageLink'
import StageScoutStories from './StageScoutStories.vue'
import StageJump from './StageJump.vue'
import StageSetterNet from './StageSetterNet.vue'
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
    { team_id: 'h', roster_entry_id: 'p3', name: '第二舉球', jersey_number: '7' },
  ],
} as CoachMatchAnalytics
const scene: DistributionScene = {
  kind: 'distribution',
  home: {
    team: 'h',
    total: 8,
    known: 7,
    manual: 3,
    others: othersOf([{ setter: 'p3', count: 2, targets: [{ target: 'p2', count: 2 }] }]),
    first: { setter: 'p1', target: 'p2', choices: 5, count: 5, manual: 3, won: 2, along: 0.2 },
    second: null,
    third: null,
    fourth: null,
    fifth: null,
  },
  away: {
    team: 'a',
    total: 3,
    known: 0,
    manual: 0,
    others: othersOf([]),
    first: null,
    second: null,
    third: null,
    fourth: null,
    fifth: null,
  },
}

afterEach(() => vi.unstubAllGlobals())
describe('stage distribution picture', () => {
  it('shows where a chosen setter sends the ball, and says when nobody knows', async () => {
    const chosen = { ...scene, pick: { set: 2, home: 'p1', away: null } }
    const view = mount(StageScoutStories, {
      props: { match, scene: chosen, analytics, still: true },
      global: {
        components: { StageJump, StageSetterNet },
        stubs: {
          StageFit: { props: ['text'], template: '<span>{{ text }}</span>' },
          StageCount: { props: ['to', 'suffix'], template: '<span>{{ to }}{{ suffix }}</span>' },
        },
      },
    })
    const fan = view.getComponent(StageSetterNet)
    expect(fan.get('.setter').text()).toContain('舉球員')
    expect(fan.get('.setter').text()).toContain('5 球')
    expect(fan.findAll('.target')).toHaveLength(1)
    expect(fan.get('.target').text()).toContain('15攻擊手')
    expect(fan.get('.target').text()).toContain('100%')
    expect(fan.get('.target').text()).toContain('5 球　2 分')
    // The audience has nothing to press.
    expect(view.find('button').exists()).toBe(false)
    expect(view.text()).not.toMatch(/人工|推測|已知/)
    expect(view.get('.away p').text()).toBe('尚無舉球紀錄')
    expect(view.get('header').text()).toContain('第 2 局')
    // Everybody else who sets is there as well.
    expect(fan.findAll('.other').map(item => item.text())).toEqual(['7第二舉球2 球15'])
    expect(fan.get('.strip i').attributes('style')).toContain('--n: 2')
    await view.setProps({ analytics: null })
    expect(view.findComponent(StageSetterNet).exists()).toBe(false)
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
