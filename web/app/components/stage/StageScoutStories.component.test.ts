import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { AttackersScene, ConnectionsScene } from '~/utils/stage/stageDistribution'
import StageAttackers from './StageAttackers.vue'
import StageChains from './StageChains.vue'
import StageScoutStories from './StageScoutStories.vue'
import StageUnits from './StageUnits.vue'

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
    first: { attacker: 'h2', setter: 'h1', setterCount: 3, count: 5, won: 3, manual: 0 },
    second: { attacker: 'h4', setter: null, setterCount: null, count: 3, won: 0, manual: 0 },
    third: null,
  },
  away: null,
}
function show(scene: ConnectionsScene | AttackersScene, still = true) {
  return mount(StageScoutStories, {
    props: { match, analytics, scene, still },
    global: {
      components: { StageAttackers, StageChains, StageUnits },
      stubs: {
        StageFit: { props: ['text'], template: '<span class="fit">{{ text }}</span>' },
        StageCount: { props: ['to', 'suffix'], template: '<span>{{ to }}{{ suffix }}</span>' },
      },
    },
  })
}

describe('stage scouting stories', () => {
  it('draws a stream for what came again, with everybody once in every column', () => {
    const view = show(connections)
    const home = view.get('.home').getComponent(StageChains)
    // Once is no habit.
    expect(home.findAll('.stream')).toHaveLength(2)
    expect(home.findAll('.person').map(person => person.text())).toEqual([
      '1接發員',
      '2舉球員',
      '3攻擊手8 次',
      '4Surname3 次',
    ])
    expect(home.find('.ball').exists()).toBe(false)
    view.unmount()
  })
  it('lets a ball fly along every stream', () => {
    const view = show(connections, false)
    const away = view.get('.away').getComponent(StageChains)
    expect(away.findAll('.ball')).toHaveLength(2)
    for (const [index, ball] of away.findAll('.ball').entries())
      expect(ball.attributes('style')).toContain(away.findAll('.stream')[index]!.attributes('d'))
    view.unmount()
  })
  it('shows every attack as a piece, solid when it won, and hides stale roster data', async () => {
    const view = show(attackers)
    expect(view.get('h1').text()).toBe('攻擊重心')
    const [first, second] = view.get('.home').getComponent(StageAttackers).findAll('li')
    expect(first!.text()).toContain('3 球由 2 號舉')
    expect(first!.findAll('.units i')).toHaveLength(5)
    expect(first!.findAll('.units .hollow')).toHaveLength(2)
    expect(first!.get('strong').text()).toBe('3／5')
    expect(second!.find('small').exists()).toBe(false)
    expect(view.get('.away p').text()).toBe('還沒有攻擊紀錄')
    await view.setProps({ analytics: null })
    expect(view.find('li').exists()).toBe(false)
    expect(view.text()).not.toContain('h2')
    view.unmount()
  })
})
