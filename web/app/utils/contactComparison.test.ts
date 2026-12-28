import { describe, it, expect } from 'vitest'
import {
  contactQuery,
  includesContact,
  isRight,
  locateContact,
  pairsOf,
  resultText,
  score,
  type ContactRow,
  type Result,
} from './contactComparison'

const saw = (label: string | null, more: Partial<Result> = {}): Result => ({
  rally: 'a',
  run: 'run',
  track: 1,
  frame: 10,
  label,
  kmh: null,
  shiftUs: 0,
  ...more,
})
const touch = (
  kind: ContactRow['kind'],
  original: Result,
  marked: Result,
  automatic?: Result,
): ContactRow => ({
  set: 1,
  ordinal: 9,
  seq: 0,
  timeUs: 166667,
  team: null,
  jersey: null,
  kind,
  results: { original, marked, ...(automatic && { automatic }) },
})
const pair = ['original', 'marked'] as const

describe('contact comparison', () => {
  it('takes a set, a dig and a block for the other touches, but no serve or spike', () => {
    const right = (label: string | null) =>
      isRight(touch('other', saw(label), saw(null)), 'original')
    expect(['setting', 'digging', 'blocking'].map(right)).toEqual([true, true, true])
    expect(['serving', 'spiking', 'standing', null].map(right)).toEqual([
      false,
      false,
      false,
      false,
    ])
    expect(isRight(touch('receive', saw('setting'), saw('digging')), 'original')).toBe(false)
  })
  it('counts a missed touch as wrong and leaves out what is not analysed yet', () => {
    const missed = saw(null, { state: 'missed' })
    const waiting = saw(null, { state: 'waiting' })
    const rows = [
      touch('spike', saw('spiking'), waiting, missed),
      touch('spike', saw('digging'), saw('spiking'), saw('spiking')),
    ]
    expect(score(rows, 'original')).toEqual({ hits: 1, total: 2, rate: '50.0%' })
    expect(score(rows, 'marked')).toEqual({ hits: 1, total: 1, rate: '100.0%' })
    expect(score(rows, 'automatic')).toEqual({ hits: 1, total: 2, rate: '50.0%' })
    expect(score([], 'original').rate).toBe('—')
    expect(resultText(missed)).toBe('沒抓到')
    expect(resultText(waiting)).toBe('分析中')
    expect(includesContact(rows[0]!, 'lost', pair)).toBe(false)
    expect(includesContact(rows[0]!, 'different', pair)).toBe(false)
    expect(includesContact(rows[0]!, 'lost', ['original', 'automatic'])).toBe(true)
  })
  it('sorts the touches by what became of them', () => {
    const gained = touch('serve', saw('spiking'), saw('serving'))
    const wrong = touch('serve', saw('spiking'), saw('digging'))
    expect(includesContact(gained, 'gained', pair)).toBe(true)
    expect(includesContact(gained, 'lost', ['marked', 'original'])).toBe(true)
    expect(includesContact(wrong, 'bothWrong', pair)).toBe(true)
    expect(includesContact(wrong, 'different', pair)).toBe(true)
  })
  it('offers a third version only when it is there', () => {
    expect(pairsOf(['original', 'marked'])).toEqual([['original', 'marked']])
    expect(pairsOf(['original', 'marked', 'automatic'])).toHaveLength(3)
  })
  it('opens the touch of a link, whichever version the link came from', () => {
    const row = touch('serve', saw('serving'), saw('serving', { rally: 'b' }))
    const list = [{ ...row, seq: 1 }, row]
    const link = contactQuery(row)
    expect(locateContact(list, link.rally, link.seq)).toBe(row)
    expect(locateContact(list, 'b', '0')).toBe(row)
    expect(locateContact(list, 'b', undefined)).toBeUndefined()
    expect(locateContact(list, undefined, '0')).toBeUndefined()
  })
})
