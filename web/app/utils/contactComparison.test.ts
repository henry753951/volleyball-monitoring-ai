import { describe, it, expect } from 'vitest'
import {
  contactQuery,
  includesContact,
  locateContact,
  score,
  pairs,
  revisedBox,
  type ContactRow,
} from './contactComparison'
const original = {
  rally: 'a',
  run: 'first',
  track: 1,
  initial: 'setting',
  final: 'digging',
  resolved: 12,
}
const row: ContactRow = {
  kind: 'digging',
  set: 1,
  ordinal: 9,
  seq: 0,
  frame: 10,
  timeUs: 166667,
  team: null,
  jersey: null,
  original,
  updated: { ...original, rally: 'b', initial: 'digging', final: 'spiking' },
}
describe('contact comparison', () => {
  it('compares the same reprocessed result with either stored run and isolates weight changes', () => {
    const result = { ...row, revised: original, unweighted: row.updated }
    expect(includesContact(result, 'gained', pairs.revision)).toBe(true)
    expect(includesContact(result, 'bothRight', pairs.baseline)).toBe(true)
    expect(includesContact(result, 'weight', pairs.revision)).toBe(true)
    expect(includesContact(result, 'weight', pairs.history)).toBe(false)
    expect(score([result], 'revised').hits).toBe(1)
  })
  it('only draws the reprocessed subject for the matching rally, contact and sample', () => {
    const result = { ...row, revised: original }
    const boxes = {
      rally: 'b',
      tracks: { 0: [[10, 7, 9, 50, 60] as [number, number, number, number, number]] },
    }
    expect(revisedBox(boxes, result, 10)).toEqual({ x: 7, y: 9, width: 50, height: 60 })
    expect(revisedBox(boxes, result, 11)).toBeUndefined()
    expect(revisedBox(boxes, { ...result, seq: 1 }, 10)).toBeUndefined()
    expect(revisedBox({ ...boxes, rally: 'a' }, result, 10)).toBeUndefined()
  })
  it('counts the final decisions and keeps missed associations in the denominator', () => {
    const missing = { ...row, updated: { ...row.updated, initial: null, final: null, track: null } }
    const rows = [row, missing, { ...row, updated: original }]
    expect(score(rows, 'updated')).toEqual({ hits: 1, total: 3, rate: '33.3%' })
    expect(score(rows, 'original').hits).toBe(3)
    expect(score([], 'original').rate).toBe('—')
    expect(includesContact(row, 'overruled')).toBe(true)
    expect(includesContact(missing, 'lost')).toBe(true)
    expect(includesContact(missing, 'overruled')).toBe(false)
  })
  it('includes disagreements even if neither version was right', () => {
    const both = { ...row, kind: 'serving' as const }
    expect(includesContact(both, 'different')).toBe(true)
    expect(includesContact(both, 'bothWrong')).toBe(true)
    expect(includesContact(both, 'lost')).toBe(false)
    expect(includesContact({ ...row, original: row.updated, updated: original }, 'gained')).toBe(
      true,
    )
  })
  it('addresses the selected touch, including sequence zero', () => {
    const list = [{ ...row, seq: 1 }, row]
    const link = contactQuery(row)
    expect(locateContact(list, link.rally, link.seq)).toBe(row)
    expect(locateContact(list, 'a', '0')).toBeUndefined()
    expect(locateContact(list, 'b', undefined)).toBeUndefined()
  })
})
