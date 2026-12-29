import { describe, expect, it } from 'vitest'
import {
  COURT_PLANS,
  fitPins,
  fromStored,
  holdingPins,
  likelyLayout,
  movePin,
  nextPoint,
  project,
  sidesRatio,
  sortCorners,
  toStored,
  type CourtMatrix,
  type Pins,
} from './courtFit'

const ASPECT = 16 / 9
/** Found by the model in two real recordings: from the stands, and from a corner of the hall. */
const STANDS: CourtMatrix = [
  0.0364018543281, -0.018058697501, 0.176095235427, 0.000684744396112, -0.0121589267938,
  0.68048916932, 0.00119305065146, -0.0350674500521, 1,
]
const CORNER: CourtMatrix = [
  0.0103054133035, -0.0351954895967, 0.416207848057, -0.00546764125221, -0.00387018003566,
  0.620308152919, -0.0199871196567, -0.0145129273938, 1,
]
const cornersOf = (matrix: CourtMatrix): Pins => {
  const { plan, layout } = fromStored(matrix, ASPECT)
  return Object.fromEntries(
    COURT_PLANS[layout].points
      .filter(item => item.corner)
      .map(item => [item.key, project(plan, item.at)!]),
  )
}
const same = (left: CourtMatrix, right: CourtMatrix) => {
  for (const at of [
    { x: 1, y: 1 },
    { x: 9, y: 4.5 },
    { x: 12, y: 8 },
  ]) {
    const [a, b] = [project(left, at)!, project(right, at)!]
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6)
  }
}

describe('placing a court', () => {
  it('goes from the stored form to the plan and back', () => {
    for (const matrix of [STANDS, CORNER]) {
      const { plan, layout } = fromStored(matrix, ASPECT)
      same(toStored(plan, layout, ASPECT), matrix)
      same(toStored(fitPins(holdingPins(plan, layout), layout)!, layout, ASPECT), matrix)
    }
  })

  it('knows a real camera from a court that lies the other way', () => {
    for (const matrix of [STANDS, CORNER]) {
      const { plan, layout } = fromStored(matrix, ASPECT)
      expect(Math.abs(Math.log(sidesRatio(plan, ASPECT)))).toBeLessThan(0.4)
      const wrong = layout === 'side' ? 'end' : 'side'
      expect(likelyLayout(cornersOf(matrix), ASPECT, wrong)).toBe(layout)
      expect(likelyLayout(cornersOf(matrix), ASPECT, layout)).toBe(layout)
    }
  })

  it('makes the same court of four corners in any order', () => {
    const right = cornersOf(STANDS)
    const [tl, tr, br, bl] = [right.tl!, right.tr!, right.br!, right.bl!]
    for (const mixed of [
      { tl: br, tr: bl, br: tl, bl: tr },
      { tl, tr: br, br: tr, bl },
      { tl: bl, tr: tl, br: tr, bl: br },
    ])
      expect(sortCorners(mixed, ASPECT)).toEqual(right)
    // With two of them it is already clear which is left.
    expect(sortCorners({ tl: tr, tr: tl }, ASPECT)).toEqual({ tl, tr })
  })

  it('refuses what cannot be a court', () => {
    expect(
      fitPins(
        {
          tl: { x: 0.1, y: 0.1 },
          tr: { x: 0.9, y: 0.1 },
          br: { x: 0.5, y: 0.2 },
          bl: { x: 0.5, y: 0.9 },
        },
        'side',
      ),
    ).toBeNull()
  })

  it('asks for the next point on the line when a corner is not to be seen', () => {
    const hidden = new Set<string>()
    const order = []
    let pins: Pins = {}
    for (;;) {
      const next = nextPoint(pins, 'side', hidden)
      if (!next) break
      if (next.key === 'bl') hidden.add('bl')
      else {
        order.push(next.key)
        pins = { ...pins, [next.key]: { x: 0, y: 0 } }
      }
    }
    expect(order).toEqual(['tl', 'tr', 'br', 'b1'])
  })

  it('lets every drawn point be moved and keeps four that hold', () => {
    const { plan, layout } = fromStored(STANDS, ASPECT)
    const pins = cornersOf(STANDS)
    const moved = movePin(pins, layout, 't1', project(plan, { x: 6, y: 0 })!)
    expect(Object.keys(moved).toSorted()).toEqual(['bl', 'br', 't1', 'tr'])
    same(fitPins(moved, layout)!, plan)
  })
})
