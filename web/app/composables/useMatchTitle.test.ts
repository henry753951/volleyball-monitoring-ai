import { describe, expect, it } from 'vitest'
import { matchDisplay } from './useMatchTitle'

const teams = [
  { name: 'Iran', shortName: 'IRI' },
  { name: 'Taipei', shortName: 'TPE' },
]

describe('matchDisplay', () => {
  it('names a match by its teams and keeps the title word for word', () => {
    const title = '【AI 測試】U17 Iran vs Taipei (Teacher)（v2：測試）'
    expect(matchDisplay({ title: ` ${title} `, teams })).toEqual({
      home: 'Iran',
      away: 'Taipei',
      label: 'Iran 對 Taipei',
      note: title,
    })
  })

  it('says nothing twice', () => {
    expect(matchDisplay({ title: 'Iran vs. Taipei', teams }).note).toBeNull()
  })

  it('falls back when the teams are not known', () => {
    expect(matchDisplay({ title: 'TEST', teams: [] })).toMatchObject({
      home: '主隊',
      label: 'TEST',
      note: null,
    })
    expect(matchDisplay(null).label).toBe('')
  })
})
