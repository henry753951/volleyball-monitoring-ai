import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { confirmedNote, likelyPlayers, tidyNote, withActor, wordsFor } from './scoutEntry'
import type { ScoutRow } from './scouting'

const player = (id: string, jersey: string, team = 't') => ({
  roster_entry_id: id,
  team_id: team,
  jersey_number: jersey,
  name: id,
})
const hit = (id: string, key: string, ordinal: number, set = 1) => ({
  roster_entry_id: id,
  action_key: key,
  rally_ordinal: ordinal,
  set_number: set,
})
const analytics = {
  players: [
    player('a', '10'),
    player('b', '2'),
    player('c', '7'),
    player('d', '4'),
    player('x', '1', 'o'),
  ],
  action_events: [
    hit('a', 'set', 5),
    hit('b', 'set', 6),
    hit('b', 'set', 7),
    hit('c', 'spike', 6),
    // Long ago, and in another set.
    hit('d', 'set', 1),
    hit('d', 'set', 6, 2),
    hit('x', 'set', 6),
  ],
} as unknown as CoachMatchAnalytics

describe('who it may have been', () => {
  const row = { setNumber: 1, ordinal: 6, teamId: 't' }
  it('puts those on court around this rally first, the likeliest of them on top', () => {
    const { near, others } = likelyPlayers(analytics, row, 'setterId')
    expect(near.map(item => item.roster_entry_id)).toEqual(['b', 'a', 'c'])
    expect(others.map(item => item.roster_entry_id)).toEqual(['d'])
  })
  it('orders the rest by number and never offers the other team', () => {
    const { near, others } = likelyPlayers(analytics, { ...row, ordinal: 20 }, 'attackerId')
    expect(near).toEqual([])
    expect(others.map(item => item.jersey_number)).toEqual(['2', '4', '7', '10'])
  })
})

describe('what is written down', () => {
  it('drops what cannot have followed', () => {
    const note = {
      hasReception: true,
      receiverId: 'a',
      hasSet: true,
      setterId: 'b',
      targetId: 'c',
      hasAttack: true,
      attackerId: 'c',
      result: '得分',
    }
    expect(tidyNote({ ...note, hasReception: false })).toEqual({ hasReception: false })
    expect(tidyNote({ ...note, hasSet: false })).toEqual({
      hasReception: true,
      receiverId: 'a',
      hasSet: false,
      hasAttack: true,
      attackerId: 'c',
      result: '得分',
    })
    expect(tidyNote({ ...note, hasAttack: false })).not.toHaveProperty('result')
  })
  it('knows that the set was for whoever attacked', () => {
    expect(withActor({}, 'attackerId', 'c')).toEqual({
      attackerId: 'c',
      hasAttack: true,
      targetId: 'c',
    })
    expect(withActor({ targetId: 'c' }, 'setterId', 'c')).toMatchObject({
      setterId: 'c',
      targetId: null,
    })
  })
  it('turns what the machine found into the word of a person', () => {
    const row = {
      teamId: 't',
      hasReception: true,
      receiverId: 'a',
      hasSet: true,
      setterId: 'b',
      targetId: null,
      hasAttack: true,
      attackerId: 'c',
    } as ScoutRow
    expect(confirmedNote({ quality: '到位' }, row)).toEqual({
      quality: '到位',
      teamId: 't',
      hasReception: true,
      receiverId: 'a',
      hasSet: true,
      setterId: 'b',
      targetId: 'c',
      hasAttack: true,
      attackerId: 'c',
    })
  })
  it('keeps words that somebody used before', () => {
    const rows = [{ quality: '#' }, { quality: '到位' }, { quality: null }] as ScoutRow[]
    expect(wordsFor('quality', rows, '自己寫的')).toEqual([
      '到位',
      '半到位',
      '不到位',
      '失誤',
      '#',
      '自己寫的',
    ])
  })
})
