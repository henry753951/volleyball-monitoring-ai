import { describe, expect, it } from 'vitest'
import {
  isYoutubeAddress,
  lastRosterOf,
  retitled,
  shortNamesOf,
  validateMatchSetup,
} from './matchSetup'

const valid = {
  title: '決賽',
  teams: [
    {
      name: '北隊',
      shortName: 'N',
      roster: [{ name: '甲', jerseyNumber: '1', position: 'OH' as const }],
    },
    {
      name: '南隊',
      shortName: 'S',
      roster: [{ name: '乙', jerseyNumber: '1', position: 'L' as const }],
    },
  ],
}

describe('match setup validation', () => {
  it('accepts two complete teams', () => expect(validateMatchSetup(valid)).toEqual([]))
  it('accepts teams without an initial roster', () => {
    expect(
      validateMatchSetup({
        ...valid,
        teams: valid.teams.map(team => ({ ...team, roster: [] })),
      }),
    ).toEqual([])
  })
  it('rejects duplicate teams and jerseys within one team', () => {
    expect(
      validateMatchSetup({
        ...valid,
        teams: [
          valid.teams[0]!,
          {
            ...valid.teams[0]!,
            roster: [
              { name: '乙', jerseyNumber: '1', position: 'MB' },
              { name: '丙', jerseyNumber: '1', position: 'S' },
            ],
          },
        ],
      }),
    ).toEqual(expect.arrayContaining(['兩隊的名稱要不同。', '北隊的名單：背號 1 出現兩次。']))
  })
  it('needs no position and no name of a player', () => {
    expect(
      validateMatchSetup({
        ...valid,
        teams: [
          {
            ...valid.teams[0]!,
            roster: [{ name: '', jerseyNumber: '8', position: 'UNSPECIFIED' as const }],
          },
          valid.teams[1]!,
        ],
      }),
    ).toEqual([])
  })
  it('makes short names that differ', () => {
    expect(shortNamesOf(' 成大 ', '台大')).toEqual(['成大', '台大'])
    const long = '國立成功大學排球代表隊男子甲組第一隊之延長名稱'
    const [first, second] = shortNamesOf(`${long}甲甲甲`, `${long}乙乙乙`)
    expect(first).not.toBe(second)
    const [one, two] = shortNamesOf(`${long}同同同甲`, `${long}同同同乙`)
    expect(one).not.toBe(two)
    expect([...one].length).toBeLessThanOrEqual(24)
  })
  it('lets a title made of the names follow them', () => {
    expect(retitled('甲 對 乙', ['甲', '乙'], ['成大', '乙'])).toBe('成大 對 乙')
    expect(retitled('甲 對 乙', ['乙', '甲'], ['乙', '成大'])).toBe('成大 對 乙')
    expect(retitled('甲 對 乙', ['甲', '乙'], ['', '乙'])).toBe('甲 對 乙')
    expect(retitled('決賽', ['甲', '乙'], ['成大', '乙'])).toBe('決賽')
  })
  it('finds the last roster of a team by its name', () => {
    const match = (id: string, roster: string[]) => ({
      teams: [{ id, name: '成大' }],
      rosterEntries: roster.map(jerseyNumber => ({
        teamId: id,
        jerseyNumber,
        name: jerseyNumber,
        position: 'UNSPECIFIED' as const,
      })),
    })
    const matches = [match('new', []), match('last', ['8']), match('old', ['1', '2'])]
    expect(lastRosterOf(matches, ' 成大 ').map(row => row.jerseyNumber)).toEqual(['8'])
    expect(lastRosterOf(matches, '台大')).toEqual([])
    expect(lastRosterOf(matches, '')).toEqual([])
  })
  it('knows an address of YouTube', () => {
    expect(isYoutubeAddress(' https://youtu.be/abc ')).toBe(true)
    expect(isYoutubeAddress('https://example.com/watch')).toBe(false)
  })
})
