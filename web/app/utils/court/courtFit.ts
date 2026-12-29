/*
 * Where the court lies in the picture. Points in the picture are shares of its width and height.
 * A stored court maps metres (18 along, 9 across, the ends left and right in the picture, the far
 * sideline first) to the picture; the analysis reads the same nine numbers.
 */
export interface Place {
  x: number
  y: number
}
export type CourtMatrix = readonly number[]
/** `side`: the net runs away from the camera, as from the stands. `end`: the court lies upright. */
export type CourtLayout = 'side' | 'end'
export interface CourtPoint {
  key: string
  name: string
  /** In metres on the plan, which lies as the court does in the picture. */
  at: Place
  corner: boolean
  /** Points on the same long line; two of each place the court. */
  line: 0 | 1
}

const point = (key: string, name: string, x: number, y: number, line: 0 | 1): CourtPoint => ({
  key,
  name,
  at: { x, y },
  corner: key.length === 2 && 'tb'.includes(key[0]!) && 'lr'.includes(key[1]!),
  line,
})
export const COURT_PLANS: Record<
  CourtLayout,
  { width: number; height: number; points: CourtPoint[] }
> = {
  side: {
    width: 18,
    height: 9,
    points: [
      point('tl', '左上角', 0, 0, 0),
      point('tr', '右上角', 18, 0, 0),
      point('br', '右下角', 18, 9, 1),
      point('bl', '左下角', 0, 9, 1),
      point('t1', '左三米線的上端', 6, 0, 0),
      point('t2', '中線的上端', 9, 0, 0),
      point('t3', '右三米線的上端', 12, 0, 0),
      point('b1', '左三米線的下端', 6, 9, 1),
      point('b2', '中線的下端', 9, 9, 1),
      point('b3', '右三米線的下端', 12, 9, 1),
    ],
  },
  end: {
    width: 9,
    height: 18,
    points: [
      point('tl', '左上角', 0, 0, 0),
      point('tr', '右上角', 9, 0, 1),
      point('br', '右下角', 9, 18, 1),
      point('bl', '左下角', 0, 18, 0),
      point('l1', '上三米線的左端', 0, 6, 0),
      point('l2', '中線的左端', 0, 9, 0),
      point('l3', '下三米線的左端', 0, 12, 0),
      point('r1', '上三米線的右端', 9, 6, 1),
      point('r2', '中線的右端', 9, 9, 1),
      point('r3', '下三米線的右端', 9, 12, 1),
    ],
  },
}
/** The lines of a court in metres of the stored form: outline, both three-metre lines, middle. */
export const COURT_LINES: ReadonlyArray<{ name: string; from: Place; to: Place }> = [
  { name: '', from: { x: 0, y: 0 }, to: { x: 18, y: 0 } },
  { name: '', from: { x: 18, y: 0 }, to: { x: 18, y: 9 } },
  { name: '', from: { x: 18, y: 9 }, to: { x: 0, y: 9 } },
  { name: '', from: { x: 0, y: 9 }, to: { x: 0, y: 0 } },
  { name: '三米線', from: { x: 6, y: 0 }, to: { x: 6, y: 9 } },
  { name: '中線', from: { x: 9, y: 0 }, to: { x: 9, y: 9 } },
  { name: '三米線', from: { x: 12, y: 0 }, to: { x: 12, y: 9 } },
]

const times = (a: CourtMatrix, b: CourtMatrix) =>
  Array.from({ length: 9 }, (_, index) => {
    const [row, column] = [Math.floor(index / 3), index % 3]
    return [0, 1, 2].reduce((sum, k) => sum + a[row * 3 + k]! * b[k * 3 + column]!, 0)
  })
/** From metres of the stored form to metres on the plan. */
const TO_PLAN: Record<CourtLayout, CourtMatrix> = {
  side: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  end: [0, -1, 9, 1, 0, 0, 0, 0, 1],
}
const FROM_PLAN: Record<CourtLayout, CourtMatrix> = {
  side: TO_PLAN.side,
  end: [0, 1, 0, -1, 0, 9, 0, 0, 1],
}
const HALF_TURN: CourtMatrix = [-1, 0, 18, 0, -1, 9, 0, 0, 1]

/** Behind the camera there is no place. */
export function project(matrix: CourtMatrix, { x, y }: Place): Place | null {
  const depth = matrix[6]! * x + matrix[7]! * y + matrix[8]!
  return depth > 1e-9
    ? {
        x: (matrix[0]! * x + matrix[1]! * y + matrix[2]!) / depth,
        y: (matrix[3]! * x + matrix[4]! * y + matrix[5]!) / depth,
      }
    : null
}

/** The one mapping that takes four points to four places. */
export function fitFour(pairs: ReadonlyArray<{ from: Place; to: Place }>): CourtMatrix | null {
  if (pairs.length !== 4) return null
  const rows = pairs.flatMap(({ from: { x, y }, to }) => [
    [x, y, 1, 0, 0, 0, -to.x * x, -to.x * y, to.x],
    [0, 0, 0, x, y, 1, -to.y * x, -to.y * y, to.y],
  ])
  for (let column = 0; column < 8; column++) {
    let best = column
    for (let row = column + 1; row < 8; row++)
      if (Math.abs(rows[row]![column]!) > Math.abs(rows[best]![column]!)) best = row
    if (Math.abs(rows[best]![column]!) < 1e-10) return null
    ;[rows[column], rows[best]] = [rows[best]!, rows[column]!]
    const pivot = rows[column]!
    for (let row = 0; row < 8; row++) {
      if (row === column) continue
      const share = rows[row]![column]! / pivot[column]!
      for (let k = column; k < 9; k++) rows[row]![k]! -= share * pivot[k]!
    }
  }
  const matrix = [...rows.map((row, index) => row[8]! / row[index]!), 1]
  return matrix.every(Number.isFinite) ? matrix : null
}

const corners = (layout: CourtLayout) =>
  ['tl', 'tr', 'br', 'bl'].map(key => COURT_PLANS[layout].points.find(item => item.key === key)!)
const cross = (a: Place, b: Place, c: Place) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** A court can look like this: all of it before the camera, not folded and not mirrored. */
export function isCourt(plan: CourtMatrix, layout: CourtLayout) {
  const at = corners(layout).map(item => project(plan, item.at))
  if (at.some(item => !item)) return false
  return at.every(
    (_, index) => cross(at[index]!, at[(index + 1) % 4]!, at[(index + 2) % 4]!) > 2e-4,
  )
}

/** Usual width of a view, for pictures from which it cannot be told: focal length over width. */
const USUAL_FOCAL = 1.2
/**
 * How far the sides are from 2 to 1 for a camera with square pixels: 1 is right, 4 or a quarter
 * is a court that was taken for one that lies the other way.
 */
export function sidesRatio(plan: CourtMatrix, aspect: number) {
  // Measured in widths of the picture from its middle.
  const column = (k: number) => {
    const depth = plan[6 + k]!
    return [plan[k]! - depth / 2, (plan[3 + k]! - depth / 2) / aspect, depth] as const
  }
  const [a, b] = [column(0), column(1)]
  const slope = a[2] * b[2]
  const found = slope === 0 ? 0 : -(a[0] * b[0] + a[1] * b[1]) / slope
  const square = found > 0.35 ** 2 && found < 5 ** 2 ? found : USUAL_FOCAL ** 2
  const length = (c: readonly [number, number, number]) =>
    Math.sqrt((c[0] ** 2 + c[1] ** 2) / square + c[2] ** 2)
  return length(a) / length(b)
}

export type Pins = Readonly<Record<string, Place>>

/** Which corner is which follows from where they lie, in whatever order they were pressed. */
export function sortCorners(pins: Pins, aspect: number): Pins {
  const keys = ['tl', 'tr', 'br', 'bl'].filter(key => pins[key])
  if (keys.length < 2) return pins
  const spots: Record<string, Place> = {
    tl: { x: -1, y: -1 },
    tr: { x: 1, y: -1 },
    br: { x: 1, y: 1 },
    bl: { x: -1, y: 1 },
  }
  const places = keys.map(key => pins[key]!)
  let best: Place[] = places
  if (keys.length === 4) {
    const middle = {
      x: places.reduce((sum, item) => sum + item.x, 0) / 4,
      y: places.reduce((sum, item) => sum + item.y, 0) / 4,
    }
    const around = places.toSorted(
      (left, right) =>
        Math.atan2(left.y - middle.y, (left.x - middle.x) * aspect) -
        Math.atan2(right.y - middle.y, (right.x - middle.x) * aspect),
    )
    best = turns(around).toSorted((left, right) => fit(right) - fit(left))[0]!
  } else best = orders(places).toSorted((left, right) => fit(right) - fit(left))[0]!
  function fit(order: readonly Place[]) {
    return keys.reduce(
      (sum, key, index) =>
        sum + order[index]!.x * aspect * spots[key]!.x + order[index]!.y * spots[key]!.y,
      0,
    )
  }
  return { ...pins, ...Object.fromEntries(keys.map((key, index) => [key, best[index]!])) }
}
const turns = <T>(items: readonly T[]) =>
  items.map((_, index) => [...items.slice(index), ...items.slice(0, index)])
const orders = <T>(items: readonly T[]): T[][] =>
  items.length < 2
    ? [[...items]]
    : items.flatMap((item, index) =>
        orders(items.filter((_, at) => at !== index)).map(rest => [item, ...rest]),
      )

/** From the plan to the picture, once four points are placed. */
export function fitPins(pins: Pins, layout: CourtLayout): CourtMatrix | null {
  const placed = COURT_PLANS[layout].points.filter(item => pins[item.key])
  if (placed.length !== 4 || placed.filter(item => item.line === 0).length !== 2) return null
  const plan = fitFour(placed.map(item => ({ from: item.at, to: pins[item.key]! })))
  if (!plan) return null
  // The mapping is known up to a sign; the court has to lie before the camera.
  const depth = plan[6]! * placed[0]!.at.x + plan[7]! * placed[0]!.at.y + plan[8]!
  const matrix = depth < 0 ? plan.map(item => -item) : plan
  return isCourt(matrix, layout) ? matrix : null
}

/** Four corners do not say which sides are the long ones; the view does. */
export function likelyLayout(pins: Pins, aspect: number, now: CourtLayout): CourtLayout {
  const off = (layout: CourtLayout) => {
    const plan = fitPins(pins, layout)
    return plan ? Math.abs(Math.log(sidesRatio(plan, aspect))) : Number.POSITIVE_INFINITY
  }
  const other = now === 'side' ? 'end' : 'side'
  return off(other) + 0.2 < off(now) ? other : now
}

/** The stored form: the ends left and right in the picture. */
export function toStored(plan: CourtMatrix, layout: CourtLayout, aspect: number): CourtMatrix {
  const matrix = times(plan, TO_PLAN[layout])
  const [left, right] = [project(matrix, { x: 7, y: 4.5 }), project(matrix, { x: 11, y: 4.5 })]
  const turned =
    left && right && left.x * aspect > right.x * aspect ? times(matrix, HALF_TURN) : matrix
  return turned.map(item => item / turned[8]!)
}
export function fromStored(matrix: CourtMatrix, aspect: number) {
  const [left, right] = [project(matrix, { x: 5, y: 4.5 }), project(matrix, { x: 13, y: 4.5 })]
  const along = left && right ? { x: (right.x - left.x) * aspect, y: right.y - left.y } : null
  const layout: CourtLayout = along && Math.abs(along.y) > Math.abs(along.x) ? 'end' : 'side'
  // On the plan the end that is higher up in the picture is at the top.
  const upright = layout === 'end' && along && along.y < 0 ? times(matrix, HALF_TURN) : matrix
  return { layout, plan: times(upright, FROM_PLAN[layout]) }
}

/** How far outside the picture a point can still be placed. */
export const REACH = 0.075
const within = ({ x, y }: Place, reach: number) =>
  x >= -reach && x <= 1 + reach && y >= -reach && y <= 1 + reach
export const inPicture = (place: Place) => within(place, 0)
export const inReach = (place: Place) => within(place, REACH)

/** Two points of each long line, as far apart as the picture allows, that hold the court. */
export function holdingPins(plan: CourtMatrix, layout: CourtLayout): Pins {
  const pins: Record<string, Place> = {}
  for (const line of [0, 1] as const) {
    const all = COURT_PLANS[layout].points
      .filter(item => item.line === line)
      .toSorted((left, right) => left.at.x + left.at.y - right.at.x - right.at.y)
      .flatMap(item => {
        const place = project(plan, item.at)
        return place ? [{ key: item.key, place }] : []
      })
    const near = all.filter(item => inReach(item.place))
    const usable = near.length >= 2 ? near : all
    for (const item of [usable[0], usable.at(-1)]) if (item) pins[item.key] = item.place
  }
  return pins
}

/** Moves one point. One that was only drawn takes the place of the nearest one that held. */
export function movePin(pins: Pins, layout: CourtLayout, key: string, to: Place): Pins {
  if (pins[key]) return { ...pins, [key]: to }
  const all = COURT_PLANS[layout].points
  const own = all.find(item => item.key === key)
  if (!own) return pins
  const away = (item: CourtPoint) => Math.hypot(item.at.x - own.at.x, item.at.y - own.at.y)
  const held = all.filter(item => item.line === own.line && pins[item.key])
  const next = { ...pins, [key]: to }
  if (held.length >= 2)
    delete next[held.toSorted((left, right) => away(left) - away(right))[0]!.key]
  return next
}

/** The point to place next: the corners, and for one that is not to be seen the next on its line. */
export function nextPoint(
  pins: Pins,
  layout: CourtLayout,
  hidden: ReadonlySet<string>,
): CourtPoint | null {
  const { points } = COURT_PLANS[layout]
  for (const corner of points.filter(item => item.corner)) {
    if (points.filter(item => item.line === corner.line && pins[item.key]).length >= 2) continue
    const away = (item: CourtPoint) => Math.hypot(item.at.x - corner.at.x, item.at.y - corner.at.y)
    const next = points
      .filter(item => item.line === corner.line && !hidden.has(item.key))
      .toSorted((left, right) => away(left) - away(right))[0]
    if (next && !pins[next.key]) return next
  }
  return null
}
