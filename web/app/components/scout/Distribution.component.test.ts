import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { scoutingRows, type ScoutNote } from '~/utils/scout/scouting'
import ScoutDistribution from './Distribution.vue'
import ScoutFlow from './Flow.vue'
import UiTabs from '../ui/Tabs.vue'

function viewFor(notes: ScoutNote[]) {
  const analytics = {
    match: { id: 'm' },
    players: [],
    teams: [],
    rallies: notes.map((_, i) => ({ id: String(i), set_number: 1, ordinal: i + 1 })),
  } as unknown as CoachMatchAnalytics
  const rows = scoutingRows(
    analytics,
    Object.fromEntries(
      notes.map((item, i) => [String(i), { teamId: 'a', receiverId: '11', hasSet: true, ...item }]),
    ),
  )
  const view = mount(ScoutDistribution, {
    props: { rows, player: id => id ?? '未知' },
    global: { components: { UiTabs, ScoutFlow }, stubs: { ScoutBreakdown: true } },
  })
  return { view, rows }
}
it('uses only known targets in the denominator and drills into the same rallies on phone and desktop', async () => {
  const known = { setterId: '6', targetId: '2', organization: 'repair' as const }
  const { rows, view } = viewFor([
    known,
    known,
    { ...known, targetId: '4' },
    { ...known, targetId: null },
    { ...known, organization: 'normal' },
  ])
  await view
    .findAll('.ui-tabs button')
    .find(b => b.text() === '舉給誰')!
    .trigger('mousedown', { button: 0 })
  for (const selector of ['.matrix', '.stack']) {
    const cell = view.find(selector + ' .cell')
    expect(cell.text()).toContain('66.7%')
    await cell.trigger('click')
    expect(view.emitted('inspect')?.at(-1)?.[1]).toEqual(rows.slice(0, 2))
  }
  const unknown = view.findAll('.matrix tr')[1]!.findAll('button').at(-1)!
  await unknown.trigger('click')
  expect(view.emitted('inspect')?.at(-1)?.[1]).toEqual([rows[3]])
})
it('keeps the actual attacker separate from the player targeted by the setter', async () => {
  const note = { setterId: '6', targetId: '2', attackerId: '9', hasAttack: true }
  const { rows, view } = viewFor([note, { ...note, hasAttack: false, attackerId: null }])
  await view
    .findAll('.ui-tabs button')
    .find(b => b.text() === '誰接、誰舉、誰打')!
    .trigger('mousedown', { button: 0 })
  expect(view.find('.paths').text()).toContain('9')
  await view.find('.paths button').trigger('click')
  expect(view.emitted('inspect')?.at(-1)?.[1]).toEqual([rows[0]])
})

it('shows a tap-to-filter first attack overview with separate incomplete sequences', async () => {
  const { view, rows } = viewFor([
    { receiverId: '5', setterId: '6', targetId: '7', attackerId: '2' },
    { receiverId: '4', setterId: null, targetId: '7', attackerId: '8' },
    { receiverId: '5', setterId: '6', attackerId: '6' },
    { receiverId: '5', setterId: '6', attackerId: '5' },
  ])
  expect(view.findAll('.paths button')).toHaveLength(2)
  const hitter = view.get('[aria-label="攻擊 2 1 次"]')
  await hitter.trigger('click')
  expect(view.emitted('choose')?.at(-1)).toEqual(['attackerId', '2'])
  await view.setProps({ filters: { attackerId: '2' } })
  expect(hitter.attributes('aria-pressed')).toBe('true')
  await view.get('.unknown').trigger('click')
  expect(view.emitted('inspect')?.at(-1)).toEqual(['舉球，看不出是誰', [rows[1]]])
  view.unmount()
})
