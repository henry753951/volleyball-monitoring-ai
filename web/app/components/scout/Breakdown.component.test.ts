import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { scoutingRows, type ScoutNote } from '~/utils/scout/scouting'
import ScoutBreakdown from './Breakdown.vue'
import UiTabs from '../ui/Tabs.vue'

function detail(notes: ScoutNote[]) {
  const entry = { teamId: 'a', receiverId: '11', quality: '到位' }
  const data = {
    match: { id: 'm' },
    players: [],
    teams: [],
    rallies: notes.map((_, i) => ({ id: String(i), ordinal: i + 1, set_number: 1 })),
  } as unknown as CoachMatchAnalytics
  const rows = scoutingRows(
    data,
    Object.fromEntries(notes.map((n, i) => [String(i), { ...entry, ...n }])),
  )
  const view = mount(ScoutBreakdown, {
    props: { rows, player: id => (id ? id + ' 號' : '未知') },
    global: { components: { UiTabs } },
  })
  const select = (label: string) =>
    view
      .findAll('.ui-tabs button')
      .find(b => b.text() === label)!
      .trigger('click')
  const inspected = () => view.emitted('inspect')?.at(-1)
  return { rows, view, select, inspected }
}

it('uses a per-receiver denominator and opens exactly the known and unknown quality samples', async () => {
  const { view, rows, inspected } = detail([
    {},
    { quality: '半到位' },
    { quality: null },
    { receiverId: '9', quality: null },
    { hasReception: false },
  ])
  expect(view.findAll('tbody tr')).toHaveLength(2)
  expect(view.get('.share').text()).toContain('50%')
  await view.get('.share').trigger('click')
  expect(inspected()?.[1]).toEqual([rows[0]])
  await view.get('[aria-label="11 號 不知道接發品質 1 球"]').trigger('click')
  expect(inspected()?.[1]).toEqual([rows[2]])
  await view.get('.guide button').trigger('click')
  expect(inspected()?.[1]).toEqual([rows[4]])
  view.unmount()
})

it('separates an absent set from an unknown handler for the same pass quality', async () => {
  const { view, rows, select, inspected } = detail([
    { setterId: '4' },
    { hasSet: false },
    { hasSet: true },
    { hasSet: null },
    { quality: '半到位', setterId: '9' },
  ])
  await select('誰舉球')
  expect(view.findAll('tbody tr')).toHaveLength(2)
  expect(view.get('.share').text()).toContain('100%')
  await view.get('[aria-label="11 號 · 到位 沒有舉球 1 球"]').trigger('click')
  expect(inspected()?.[1]).toEqual([rows[1]])
  await view.get('[aria-label="11 號 · 到位 不知道舉球的人 2 球"]').trigger('click')
  expect(inspected()?.[1]).toEqual([rows[2], rows[3]])
  view.unmount()
})

it('keeps attack origin, observed landing, type and result separate and never awards an unknown result', async () => {
  const { view, rows, select, inspected } = detail([
    {
      attackerId: '8',
      attackPosition: '右側',
      attackType: '吊球',
      landing: '左後',
      result: '直接得分',
    },
    { attackerId: '8' },
    { hasAttack: false, targetId: '8' },
  ])
  for (const [field, value] of [
    ['起攻位置', '右側'],
    ['攻擊球種', '吊球'],
    ['落點', '左後'],
    ['攻擊結果', '直接得分'],
  ] as const) {
    await select(field)
    expect(view.get('.share').text()).toContain(value)
    expect(view.get('.share').text()).toContain('100%')
    await view.get('.share').trigger('click')
    expect(inspected()?.[1]).toEqual([rows[0]])
    await view.get('[aria-label="8 號 不知道' + field + ' 1 球"]').trigger('click')
    expect(inspected()?.[1]).toEqual([rows[1]])
  }
  await view.setProps({ rows: [] })
  expect(view.find('table').exists()).toBe(false)
  expect(view.get('.empty').text()).toContain('攻擊')
  view.unmount()
})
