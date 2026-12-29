import { expect, it } from 'vitest'
import {
  HOLD_MS,
  planHighlight,
  highlightTime,
  type HighlightScript,
} from '~/utils/replay/highlightScript'
import { shot } from './graphics'
import type { Edit } from './refine'

const single = planHighlight({ hit: 5, dead: 6, film: 9 })
const spike = planHighlight({ hit: 5, block: 5.1, dead: 6.4, film: 9 })
const block = planHighlight({ hit: 5, block: 5.1, blockWins: true, dead: 6.4, film: 9 })
const edit = (script: HighlightScript, at: number, state: Partial<Edit> = {}): Edit => ({
  trackId: 1,
  hitFrame: 300,
  script,
  at,
  ...(script.last > script.hit ? { block: { frame: 306, trackId: 7, seconds: script.last } } : {}),
  ...state,
})
/** Every picture of the show, as the audience sees it. */
function* show(script: HighlightScript) {
  for (let at = script.start; at < script.decide; at += 1 / 240) yield shot(edit(script, at))
  for (let i = 0; i <= 60; i++) yield shot(edit(script, script.decide, { impact: i / 60 }))
  for (let at = script.decide; at <= script.end; at += 1 / 240)
    yield shot(edit(script, at, { struck: true }))
}

it.each([
  ['a hit', single],
  ['a spike before a block', spike],
  ['a block', block],
])('makes one smooth move of %s', (_name, script) => {
  const all = [...show(script)]
  for (const key of ['blend', 'orbit', 'approach', 'edge', 'transfer', 'pullout'] as const) {
    for (let i = 1; i < all.length; i++)
      expect(Math.abs(all[i]![key] - all[i - 1]![key])).toBeLessThan(0.2)
    // Everything rises once; the twin, the turn and the outline also go once.
    const peak = all.findIndex(view => view[key] > 0.99)
    if (key === 'transfer' && script === single) expect(peak).toBe(-1)
    else expect(peak).toBeGreaterThan(0)
  }
  expect(all[0]).toMatchObject({ blend: 0, orbit: 0, approach: 0 })
  expect(all.at(-1)).toMatchObject({ blend: 0, orbit: 0, edge: 0, pullout: 1, flight: 1 })
})

it('only turns while the twin covers the film, so both pictures always match in a dissolve', () => {
  for (const script of [single, spike, block])
    for (const view of show(script)) if (view.orbit > 0.005) expect(view.blend).toBeGreaterThan(0.7)
})

it('starts the twin before the contact and has it all there at the hit', () => {
  for (const script of [single, spike, block]) {
    expect(shot(edit(script, script.twin)).blend).toBe(0)
    expect(shot(edit(script, script.hit)).blend).toBe(1)
  }
})

it('waits for the hold when the clock of the film crosses the contact first', () => {
  const held = shot(edit(block, block.decide, { impact: 0 }))
  expect(shot(edit(block, block.decide + 0.02))).toEqual(held)
  expect(shot(edit(block, block.decide, { impact: 1 }))).toEqual(
    shot(edit(block, block.decide, { struck: true })),
  )
})

it('hands the outline over from the spiker to the blocker, before the hold of a winning block', () => {
  expect(shot(edit(block, 5)).transfer).toBeCloseTo(0)
  expect(shot(edit(block, 5.05)).transfer).toBeGreaterThan(0.2)
  expect(shot(edit(block, 5.1, { impact: 0 }))).toMatchObject({ transfer: 1 })
  expect(shot(edit(block, 5.1, { impact: 0.9 })).edge).toBeGreaterThan(0.99)
  // A winning spike keeps it through its own hold.
  expect(shot(edit(spike, 5, { impact: 0.9 })).transfer).toBeCloseTo(0)
  expect(shot(edit(spike, 5.1, { struck: true })).transfer).toBeCloseTo(1)
})

it('keeps the camera moving through the hold', () => {
  const orbit = (impact: number) => shot(edit(single, 5, { impact })).orbit
  expect(orbit(0.7) - orbit(0.3)).toBeGreaterThan(0.1)
  expect(highlightTime(single, 5, 1) - highlightTime(single, 5, 0)).toBeCloseTo(HOLD_MS / 1_000)
})
