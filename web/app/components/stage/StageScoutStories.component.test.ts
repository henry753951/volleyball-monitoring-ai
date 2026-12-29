import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  placesOf,
  type AttackersScene,
  type ConnectionsScene,
} from '~/utils/stage/stageDistribution'
import StageAttackers from './StageAttackers.vue'
import StageStreams from './StageStreams.vue'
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
    known: 11,
    manual: 0,
    ...placesOf('connections', [row(2, 7), row(3, 3), row(4, 1)]),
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
    ...placesOf('attackers', [
      { attacker: 'h2', setter: 'h1', setterCount: 3, count: 5, won: 3, manual: 0 },
      { attacker: 'h4', setter: null, setterCount: null, count: 3, won: 0, manual: 0 },
    ]),
  },
  away: null,
}
function show(scene: ConnectionsScene | AttackersScene, still = true) {
  return mount(StageScoutStories, {
    props: { match, analytics, scene, still },
    global: {
      components: { StageAttackers, StageStreams, StageUnits },
      stubs: {
        StageFit: { props: ['text'], template: '<span class="fit">{{ text }}</span>' },
        StageCount: { props: ['to', 'suffix'], template: '<span>{{ to }}{{ suffix }}</span>' },
      },
    },
  })
}

describe('stage scouting stories', () => {
  it('draws every way with everybody once in every column', () => {
    const view = show(connections)
    const home = view.get('.home').getComponent(StageStreams)
    // Three ways of three touches: two streams each.
    expect(home.findAll('.stream')).toHaveLength(6)
    const people = home.findAll('.person').map(person => person.text())
    expect(people).toHaveLength(5)
    expect(people[0]).toBe('1接發員11 球')
    expect(people.slice(2)).toEqual(['3攻擊手7 球', '4Surname3 球', '?左翼1 球'])
    expect(home.find('.flier').exists()).toBe(false)
    view.unmount()
  })
  it('makes a stream as thick as the balls in it, and says what has no room', () => {
    const view = mount(StageStreams, {
      props: {
        columns: ['舉球', '攻擊'],
        rows: [
          { people: ['#1 甲', '#2 乙'], count: 6 },
          { people: ['#3 丙', '#2 乙'], count: 2 },
        ],
        total: 10,
      },
      global: {
        stubs: { StageFit: { props: ['text'], template: '<span>{{ text }}</span>' } },
      },
    })
    const [most, least] = view.findAll('.stream').map(way => Number(way.attributes('stroke-width')))
    expect(most! / least!).toBeCloseTo(3)
    expect(view.text()).toContain('另有 2 球走別的路')
    for (const [index, ball] of view.findAll('.flier').entries())
      expect(ball.attributes('style')).toContain(view.findAll('.stream')[index]!.attributes('d'))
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
