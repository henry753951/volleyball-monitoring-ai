import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { BOARD } from '~/lib/stage/stageMotion'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { AttackersScene, ConnectionsScene } from '~/utils/stage/stageDistribution'
import StageScoutStories from './StageScoutStories.vue'

const match = {
  id: 'm',
  teams: [
    { id: 'h', name: '主隊' },
    { id: 'a', name: '客隊' },
  ],
} as CoachMatchState['match']
const analytics = {
  match: { id: 'm' },
  players: ['h', 'a'].flatMap(team_id =>
    ['接發員', '舉球員', '攻擊手', 'Player With A Long Surname', '左翼'].map((name, i) => ({
      team_id,
      roster_entry_id: team_id + i,
      jersey_number: i === 4 ? '' : String(i + 1),
      name,
    })),
  ),
} as CoachMatchAnalytics
function lines(team: string) {
  const row = (n: number, count: number) => ({
    receiver: team + '0',
    setter: team + '1',
    attacker: team + n,
    count,
    manual: 0,
  })
  return {
    team,
    total: 15,
    known: 12,
    manual: 0,
    first: row(2, 8),
    second: row(3, 3),
    third: row(4, 1),
  }
}
const connections: ConnectionsScene = { kind: 'connections', home: lines('h'), away: lines('a') }
const attackers: AttackersScene = {
  kind: 'attackers',
  home: {
    team: 'h',
    total: 10,
    known: 8,
    manual: 0,
    first: { attacker: 'h2', setter: 'h1', setterCount: 3, count: 5, manual: 0 },
    second: { attacker: 'h4', setter: null, setterCount: null, count: 3, manual: 0 },
    third: null,
  },
  away: null,
}
function show(scene: ConnectionsScene | AttackersScene, still = true) {
  return mount(StageScoutStories, {
    props: { match, analytics, scene, still },
    global: {
      stubs: {
        StageFit: { props: ['text', 'width'], template: '<span>{{ text }}</span>' },
        BitsCountUp: {
          name: 'BitsCountUp',
          props: ['to', 'suffix', 'duration', 'delay'],
          template: '<span>{{ to }}{{ suffix }}</span>',
        },
      },
    },
  })
}

describe('stage scouting stories', () => {
  it('fits all three contacts in each row, preserving names even without a jersey', () => {
    const view = show(connections)
    expect(view.classes()).toContain('still')
    expect(view.findAll('.chain')).toHaveLength(6)
    const first = view.get('.home li')
    expect(first.findAll('.actor').map(v => v.text())).toEqual(['1接發員', '2舉球員', '3攻擊手'])
    expect(first.get('.share strong').text()).toBe('66.7%')
    expect(first.get('.share span').text()).toBe('8 次')
    expect(view.get('.away').text()).toContain('Player With A Long Surname')
    expect(view.get('.away li:last-child .actor:last-child').text()).toBe('左翼')
    expect(view.get('.home h2 small').text()).toContain('12 次')
    expect(view.findComponent({ name: 'BitsCountUp' }).exists()).toBe(false)
    view.unmount()
  })
  it('uses a single moving ball on the drawn path, with the board timing for each percentage', () => {
    const view = show(connections, false)
    expect(view.classes()).not.toContain('still')
    for (const [i, item] of view.findAll('.away li').entries()) {
      expect(item.findAll('.ball')).toHaveLength(1)
      expect(item.get('.ball').attributes('style')).toContain(item.get('.trace').attributes('d'))
      const count = item.getComponent({ name: 'BitsCountUp' })
      expect(count.props()).toMatchObject({
        duration: BOARD.count,
        delay: BOARD.inDelay + i * BOARD.step,
      })
    }
    view.unmount()
  })
  it('pairs attackers only with a unique leading setter and hides stale roster data', async () => {
    const view = show(attackers)
    expect(view.get('h1').text()).toBe('攻擊重心')
    expect(view.get('.home .attack .number').text()).toBe('3')
    expect(view.get('.home .setter').text()).toContain('#2 舉球員')
    expect(view.get('.home .setter').text()).toContain('3 次')
    expect(view.get('.home .share strong').text()).toBe('62.5%')
    expect(view.get('.home li:last-child').find('.setter').exists()).toBe(false)
    expect(view.get('.away').find('li').exists()).toBe(false)
    expect(view.find('.flight').exists()).toBe(false)
    await view.setProps({ analytics: null })
    expect(view.find('li').exists()).toBe(false)
    expect(view.text()).not.toContain('h2')
    view.unmount()
  })
})
