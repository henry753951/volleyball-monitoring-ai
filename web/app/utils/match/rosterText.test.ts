import { describe, expect, it } from 'vitest'
import {
  cleanRoster,
  keepRosterIds,
  parseRosterText,
  rosterProblem,
  withAddedElsewhere,
} from './rosterText'

const one = (line: string) => {
  const [row] = parseRosterText(line)
  return row && [row.jerseyNumber, row.name, row.position]
}

describe('a pasted roster', () => {
  it.each([
    ['8 王小明 舉球', ['8', '王小明', 'S']],
    ['王小明 #8', ['8', '王小明', 'UNSPECIFIED']],
    ['8', ['8', '8 號', 'UNSPECIFIED']],
    ['8號', ['8', '8 號', 'UNSPECIFIED']],
    ['8號王小明(舉球)', ['8', '王小明', 'S']],
    ['王小明8', ['8', '王小明', 'UNSPECIFIED']],
    ['主攻\t王小明\t12', ['12', '王小明', 'OH']],
    ['"12","王小明","MB"', ['12', '王小明', 'MB']],
    ['８，王小明，自由球員', ['8', '王小明', 'L']],
    ['背號 7 林大同 隊長', ['7', '林大同', 'UNSPECIFIED']],
    ['No.10 Juan Carlos OPP', ['10', 'Juan Carlos', 'OPP']],
    ['10 Anna S Lee', ['10', 'Anna S Lee', 'UNSPECIFIED']],
    ['8 王小明 185cm 72 kg 副攻', ['8', '王小明', 'MB']],
    ['1. 王小明', ['1', '王小明', 'UNSPECIFIED']],
    ['1. 王小明 #18', ['18', '王小明', 'UNSPECIFIED']],
    ['王小明', ['', '王小明', 'UNSPECIFIED']],
  ])('reads %s', (line, row) => expect(one(line)).toEqual(row))

  it('leaves out headings, empty lines and lines that are there twice', () => {
    expect(
      parseRosterText('背號\t姓名\t位置\r\n8\t王小明\t舉球\r\n\r\n8\t王小明\t舉球\r\n9\t李四\t'),
    ).toEqual([
      { jerseyNumber: '8', name: '王小明', position: 'S' },
      { jerseyNumber: '9', name: '李四', position: 'UNSPECIFIED' },
    ])
  })
  it('takes a line of nothing but numbers for that many players', () => {
    const shirts = (text: string) => parseRosterText(text).map(row => row.jerseyNumber)
    expect(shirts('1 2 5 8 12')).toEqual(['1', '2', '5', '8', '12'])
    expect(shirts('1、2、5\n8, 12')).toEqual(['1', '2', '5', '8', '12'])
    // A height beside a number is not a player.
    expect(shirts('8 183')).toEqual(['8'])
  })

  it('does not take a column that counts the lines for the number', () => {
    expect(parseRosterText('1\t18\t甲\n2\t7\t乙\n3\t10\t丙').map(row => row.jerseyNumber)).toEqual([
      '18',
      '7',
      '10',
    ])
  })
})

describe('checks before sending', () => {
  const row = (jerseyNumber: string, name = '') => ({
    jerseyNumber,
    name,
    position: 'UNSPECIFIED' as const,
  })
  it('names a player by the number and drops empty lines', () => {
    expect(cleanRoster([row(' 8 '), row('')])).toEqual([row('8', '8 號')])
  })
  it('says what the server would refuse', () => {
    expect(rosterProblem([row('8'), row('9', '甲')])).toBeNull()
    expect(rosterProblem([row('', '甲')])).toBe('「甲」沒有背號。')
    expect(rosterProblem([row('8', '甲'), row('8', '乙')])).toBe('背號 8 出現兩次。')
    expect(rosterProblem([row('8', '甲'), row('9', '甲')])).toBe('「甲」出現兩次。')
  })
  it('keeps the entry of a player by number, then by name', () => {
    const existing = [
      { id: 'a', ...row('8', '甲') },
      { id: 'b', ...row('9', '乙') },
      { id: 'c', ...row('10', '丙') },
    ]
    expect(
      keepRosterIds(existing, [
        row('8', '甲改'),
        row('19', '乙'),
        row('10', '丙'),
        row('3', '丁'),
      ]).map(entry => entry.id),
    ).toEqual(['a', 'b', 'c', undefined])
  })
})

it('keeps the players that another page has added meanwhile, but not those removed here', () => {
  const row = (id: string, jerseyNumber: string) => ({
    id,
    jerseyNumber,
    name: jerseyNumber,
    position: 'UNSPECIFIED' as const,
  })
  const [one, two, three, again] = [row('a', '1'), row('b', '2'), row('c', '3'), row('d', '1')]
  expect(withAddedElsewhere([one], [one, two], [one, two, three, again])).toEqual([one, three])
})
