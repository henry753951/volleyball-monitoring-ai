import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { scoutingRows, type ScoutNote } from '~/utils/scouting'
import ScoutPlayer from './ScoutPlayer.vue'
import UiTabs from './ui/Tabs.vue'

const match = { id: 'm' } as CoachMatchState['match']
const replay = defineComponent({
  props: ['match', 'rallyId', 'focus', 'at', 'asked'],
  template: '<div class="movie"/>',
})
function playerView() {
  const plays: ScoutNote[] = [
    { receiverId: 'a', setterId: 'b', attackerId: 'c' },
    { receiverId: 'a', setterId: 'c', attackerId: 'a' },
    { receiverId: 'c', setterId: 'a', targetId: 'b', attackerId: 'c' },
    { receiverId: 'b', setterId: 'c', attackerId: 'a' },
    { receiverId: 'c', hasSet: false, attackerId: 'a' },
    { receiverId: 'c', setterId: 'b', targetId: 'a', attackerId: 'c' },
    { receiverId: 'b', setterId: null, hasSet: true, attackerId: 'a' },
  ]
  const analytics = {
    match,
    teams: [],
    players: ['a', 'b', 'c'].map((id, i) => ({
      roster_entry_id: id,
      team_id: 't',
      jersey_number: String(i + 1),
    })),
    rallies: plays.map((_, i) => ({ id: 'r' + i, set_number: i < 4 ? 1 : 2, ordinal: i + 1 })),
  } as unknown as CoachMatchAnalytics
  const rows = scoutingRows(
    analytics,
    Object.fromEntries(plays.map((note, i) => ['r' + i, { ...note, teamId: 't' }])),
  )
  for (const row of rows) Object.assign(row, { seconds: 1, setterSeconds: 2, attackSeconds: 3 })
  vi.stubGlobal('useScouting', () => ({ rows: ref(rows), error: ref(null), loading: ref(false) }))
  const view = mount(ScoutPlayer, {
    props: { match, analytics, teamId: 't', playerId: 'a', setNumber: null },
    global: { components: { UiTabs, WatchRallyPlayer: replay } },
  })
  const choose = async (label: string) =>
    view
      .findAll('.ui-tabs button')
      .find(b => b.text().startsWith(label))!
      .trigger('click')
  return { view, choose }
}
afterEach(() => vi.unstubAllGlobals())
it('stays on the player, filters by the actual setter and replays the correct touch on each rally', async () => {
  const { view, choose } = playerView()
  expect(view.find('a').exists()).toBe(false)
  expect(view.findAll('.clips button')).toHaveLength(4)
  expect(view.text()).toContain('未舉球')
  expect(view.text()).toContain('未知')
  await choose('3 號')
  expect(view.findAll('.clips button')).toHaveLength(2)
  await view.get('.clips button').trigger('click')
  expect(view.getComponent(replay).props()).toMatchObject({
    focus: 'a',
    at: 3,
    rallyId: 'r1',
    asked: 1,
  })
  expect(view.emitted('reviewing')?.at(-1)).toEqual([true])
  await view.findAll('.toolbar button')[1]!.trigger('click')
  expect(view.getComponent(replay).props()).toMatchObject({ rallyId: 'r3', asked: 2 })
  await view.get('.close').trigger('click')
  expect(view.findComponent(replay).exists()).toBe(false)
  expect(view.emitted('reviewing')?.at(-1)).toEqual([false])
  view.unmount()
})
it('distinguishes receiver, setter, intended target and actual attacker and clears preview on changes', async () => {
  const { view, choose } = playerView()
  for (const [role, at, rallyId] of [
    ['接發', 1, 'r0'],
    ['舉球', 2, 'r2'],
    ['傳球對象', 2, 'r5'],
  ] as const) {
    await choose(role)
    expect(view.findComponent(replay).exists()).toBe(false)
    await view.get('.clips button').trigger('click')
    expect(view.getComponent(replay).props()).toMatchObject({ at, rallyId })
  }
  await view.setProps({ setNumber: 2 })
  expect(view.findComponent(replay).exists()).toBe(false)
  expect(view.findAll('.clips button')).toHaveLength(2)
  await view.get('.clips button').trigger('click')
  await view.setProps({ playerId: 'c' })
  expect(view.findComponent(replay).exists()).toBe(false)
  await view.setProps({ playerId: 'unknown' })
  expect(view.text()).toContain('尚無第一波紀錄')
  view.unmount()
})
