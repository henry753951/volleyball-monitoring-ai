import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  placesOf,
  type AttackersScene,
  type ConnectionsScene,
} from '~/utils/stage/stageDistribution'
import StageAttackers from './StageAttackers.vue'
import { STAGE_JUMP } from '~/lib/stage/stageLink'
import StageJump from './StageJump.vue'
import StageLanes from './StageLanes.vue'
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
      components: { StageAttackers, StageJump, StageLanes, StageUnits },
      stubs: {
        StageFit: { props: ['text'], template: '<span class="fit">{{ text }}</span>' },
        StageCount: { props: ['to', 'suffix'], template: '<span>{{ to }}{{ suffix }}</span>' },
      },
    },
  })
}

describe('stage scouting stories', () => {
  it('gives every way a lane of its own, the most frequent on top', () => {
    const view = show(connections)
    const lanes = view.get('.home').getComponent(StageLanes).findAll('li')
    expect(lanes.map(lane => lane.findAll('b').map(shirt => shirt.text()))).toEqual([
      ['1', '2', '3'],
      ['1', '2', '4'],
      ['1', '2', '?'],
    ])
    expect(lanes.map(lane => lane.get('strong').text())).toEqual(['7球', '3球', '1球'])
    expect(view.text()).not.toContain('其他')
    view.unmount()
  })
  it('asks for a player when the desk presses a name', async () => {
    const jump = vi.fn()
    const view = mount(StageJump, {
      props: { to: { kind: 'player', rosterEntryId: 'h2' }, what: '看這位球員' },
      slots: { default: 'Ran' },
      global: { provide: { [STAGE_JUMP as symbol]: jump } },
    })
    await view.get('button').trigger('click')
    expect(jump).toHaveBeenCalledExactlyOnceWith({ kind: 'player', rosterEntryId: 'h2' })
    view.unmount()
  })
  it('counts together what has no lane', () => {
    const view = mount(StageLanes, {
      props: {
        rows: Array.from({ length: 7 }, (_, index) => ({
          ids: ['a', 'b', `c${index}`],
          receiver: '#1 甲',
          setter: '#2 乙',
          attacker: `#${index + 3} 丙`,
          count: 1,
        })),
        total: 9,
      },
      global: {
        components: { StageJump },
        stubs: {
          StageFit: { props: ['text'], template: '<span>{{ text }}</span>' },
          StageCount: { props: ['to'], template: '<span>{{ to }}</span>' },
        },
      },
    })
    expect(view.findAll('li')).toHaveLength(5)
    expect(view.get('p').text()).toBe('其他 4 球')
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
    expect(view.get('.away p').text()).toBe('尚無攻擊紀錄')
    await view.setProps({ analytics: null })
    expect(view.find('li').exists()).toBe(false)
    expect(view.text()).not.toContain('h2')
    view.unmount()
  })
})
