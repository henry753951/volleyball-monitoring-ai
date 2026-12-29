import { expect, it } from 'vitest'
import { DEFAULT_REEL_RULES, parseReelRules, presetOf, reelPresets, reelScore } from './reelRules'
import { stageReel, type StageMoment } from '../stage/stageHighlights'

const moment = (ordinal: number, more: Partial<StageMoment> = {}): StageMoment => ({
  rallyId: `r${ordinal}`,
  setNumber: 1,
  ordinal,
  kind: 'spike',
  side: 'home',
  contacts: 4,
  points: { home: 5, away: 3 },
  at: 5,
  from: 2,
  to: 7,
  player: null,
  trackId: null,
  touched: false,
  ...more,
})
const best = { reel: 'best' as const, setNumber: null, rosterEntryId: null }

it('reads rules from anywhere and falls back to the usual ones', () => {
  expect(parseReelRules(null)).toEqual(DEFAULT_REEL_RULES)
  expect(parseReelRules({ perSet: 900, kinds: ['nothing'], long: 7 })).toEqual({
    ...DEFAULT_REEL_RULES,
    perSet: 25,
  })
  for (const [name, rules] of Object.entries(reelPresets)) {
    expect(presetOf(parseReelRules(JSON.parse(JSON.stringify(rules))))).toBe(name)
  }
  expect(presetOf({ ...DEFAULT_REEL_RULES, late: 0 })).toBeNull()
})

it('keeps as many of every set as the rules say, or all of them', () => {
  const moments = [
    ...Array.from({ length: 12 }, (_, i) => moment(i + 1)),
    ...Array.from({ length: 12 }, (_, i) => moment(i + 20, { setNumber: 2 })),
  ]
  expect(stageReel(moments, best)).toHaveLength(16)
  expect(stageReel(moments, best, { ...DEFAULT_REEL_RULES, perSet: 3 })).toHaveLength(6)
  expect(stageReel(moments, best, reelPresets.每一分都收)).toHaveLength(24)
  const aces = [...moments, moment(40, { kind: 'ace' })]
  expect(stageReel(aces, best, { ...reelPresets.每一分都收, kinds: ['ace'] })).toHaveLength(1)
})

it('puts first what the weights ask for', () => {
  const fast = moment(1, { kmh: 100 })
  const long = moment(2, { contacts: 9 })
  expect(reelScore(fast, reelPresets.重砲, 0)).toBeGreaterThan(reelScore(long, reelPresets.重砲, 0))
  expect(reelScore(long, reelPresets.長回合, 0)).toBeGreaterThan(
    reelScore(fast, reelPresets.長回合, 0),
  )
})
