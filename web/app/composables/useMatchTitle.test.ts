import { describe, expect, it } from 'vitest'
import { matchDisplay } from './useMatchTitle'

const teams = [
  { name: 'Iran', shortName: 'IRI' },
  { name: 'Taipei', shortName: 'TPE' },
]

describe('matchDisplay', () => {
  it('names a match by its teams and drops the remark at the end of the title', () => {
    expect(matchDisplay({ title: 'U17 Iran vs Taipei（v2：測試）', teams })).toEqual({
      home: 'Iran',
      away: 'Taipei',
      label: 'Iran 對 Taipei',
      note: 'U17 Iran vs Taipei',
    })
  })

  it('says nothing twice', () => {
    expect(matchDisplay({ title: 'Taipei vs. Iran (test) [2]', teams }).note).toBeNull()
  })

  it('drops remarks, sources and names of trials anywhere in the title', () => {
    const note = (title: string) => matchDisplay({ title, teams }).note
    expect(note('U17 (官方) 第二局')).toBe('U17 第二局')
    expect(note('【AI 測試】U17 固定視角(NAS)')).toBe('U17 固定視角')
    expect(note('Gold Medal · Final · imported MP4')).toBe('Gold Medal · Final')
    expect(note('TEST')).toBeNull()
    expect(note('【測試】')).toBeNull()
  })

  it('keeps a title that is only a remark', () => {
    expect(matchDisplay({ title: '【決賽】', teams }).note).toBe('【決賽】')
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
