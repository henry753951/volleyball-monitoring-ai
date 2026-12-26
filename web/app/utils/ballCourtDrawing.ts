import { inkOn } from '~/lib/shirtColors'
import {
  HALF_LENGTH,
  HALF_WIDTH,
  NET_BOTTOM,
  NET_TOP,
  projector,
  type CourtCamera,
  type Spot,
} from '~/lib/courtCamera'
import {
  ballSpot,
  flownUntil,
  lineStrength,
  type BallRoute,
  type FlownSpot,
} from './stageBallRoute'

const TRAIL_S = 0.5
const BALL = '#f7cf47'

export interface CourtFigure extends Spot {
  color: string
  /** Plays the ball now. */
  active?: boolean
}

/** Splits a flight where it changes between measured and calculated. */
export function stretches(spots: readonly FlownSpot[]) {
  const result: { guessed: boolean; spots: FlownSpot[] }[] = []
  for (const [index, spot] of spots.entries()) {
    if (!index) continue
    const last = result.at(-1)
    if (last && last.guessed === spot.guessed) last.spots.push(spot)
    else result.push({ guessed: spot.guessed, spots: [spots[index - 1]!, spot] })
  }
  return result
}

type Project = ReturnType<typeof projector>
/** Traces places of the court on the screen. */
function liner(context: CanvasRenderingContext2D, project: Project): Line {
  return (spots: Spot[], close = false) => {
    context.beginPath()
    for (const spot of spots) {
      const point = project(spot)
      if (point) context.lineTo(point.x, point.y)
    }
    if (close) context.closePath()
  }
}

/** The floor with the two halves in the colours of the teams, the lines and the net. */
export function drawCourt(
  context: CanvasRenderingContext2D,
  project: Project,
  {
    left,
    right,
    size = 1,
    names,
    glass = false,
    net = true,
    strong = false,
    onFloor,
  }: {
    left: string
    right: string
    size?: number
    /** Written behind each half, so they stay with their side when the court is turned. */
    names?: { left: string; right: string }
    /** Lies over a picture that has to be seen through it. */
    glass?: boolean
    net?: boolean
    /** The halves say whose they are from afar. */
    strong?: boolean
    /** Drawn on the floor, below the lines and the net. */
    onFloor?: () => void
  },
) {
  const line = liner(context, project)
  const box = (x1: number, y1: number, x2: number, y2: number) =>
    line(
      [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
      ],
      true,
    )
  // The floor is solid, so the ball and its shadow stand out from whatever lies behind.
  if (!glass) {
    box(-HALF_LENGTH - 2, -HALF_WIDTH - 1.6, HALF_LENGTH + 2, HALF_WIDTH + 1.6)
    context.fillStyle = '#14181e'
    context.fill()
  }
  for (const [from, to, color] of [
    [-HALF_LENGTH, 0, left],
    [0, HALF_LENGTH, right],
  ] as const) {
    box(from, -HALF_WIDTH, to, HALF_WIDTH)
    context.fillStyle = glass ? '#0b0d1080' : '#1e242c'
    context.fill()
    context.fillStyle = `${color}${glass ? '66' : strong ? '5c' : '2e'}`
    context.fill()
  }
  onFloor?.()
  context.strokeStyle = '#e9eef4'
  context.lineWidth = 2 * size
  box(-HALF_LENGTH, -HALF_WIDTH, HALF_LENGTH, HALF_WIDTH)
  context.stroke()
  context.strokeStyle = '#e9eef490'
  context.lineWidth = 1.5 * size
  for (const x of [-3, 3]) {
    line([
      { x, y: -HALF_WIDTH },
      { x, y: HALF_WIDTH },
    ])
    context.stroke()
  }
  if (net) drawNet(context, line, size)
  if (names && strong) {
    // A band behind each end line: whose half it is can be read from afar.
    for (const [name, end, color] of [
      [names.left, -1, left],
      [names.right, 1, right],
    ] as const) {
      const [near, far] = [end * (HALF_LENGTH + 0.35), end * (HALF_LENGTH + 2.1)]
      box(near, -HALF_WIDTH, far, HALF_WIDTH)
      context.fillStyle = color
      context.fill()
      const place = project({ x: (near + far) / 2, y: 0 })
      if (!place) continue
      context.font = `760 ${Math.max(20, place.scale * 0.86)}px 'Archivo Variable', 'Noto Sans TC Variable', system-ui, sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillStyle = inkOn(color)
      context.fillText(name, place.x, place.y)
      context.textBaseline = 'alphabetic'
    }
  } else if (names) {
    context.font = `600 ${13 * size}px 'Archivo Variable', 'Noto Sans TC Variable', system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = '#e9eef4'
    for (const [name, x] of [
      [names.left, -HALF_LENGTH - 1.1],
      [names.right, HALF_LENGTH + 1.1],
    ] as const) {
      const place = project({ x, y: 0 })
      if (place) context.fillText(name, place.x, place.y)
    }
    context.textBaseline = 'alphabetic'
  }
}

/** Draws the court and the ball at one moment of the clip. The canvas has to be empty. */
export function drawBallCourt(
  context: CanvasRenderingContext2D,
  {
    route: path,
    at,
    camera,
    left,
    right,
    players = [],
    size = 1,
    names,
    glass = false,
  }: {
    route: BallRoute
    at: number
    camera: CourtCamera
    /** Colours of the teams on the two halves. */
    left: string
    right: string
    players?: readonly CourtFigure[]
    /** Of lines and marks. */
    size?: number
    /** Written behind each half, so they stay with their side when the court is turned. */
    names?: { left: string; right: string }
    /** Lies over a picture that has to be seen through it. */
    glass?: boolean
  },
) {
  const space = path.kind === 'space'
  const project = projector(camera)
  const line = liner(context, project)
  drawCourt(context, project, { left, right, size, names, glass, net: space })
  for (const player of players) {
    const place = project(player)
    if (!place) continue
    context.beginPath()
    context.ellipse(place.x, place.y, 6 * size, 4 * size, 0, 0, 7)
    context.fillStyle = player.color
    context.fill()
    if (player.active) {
      context.strokeStyle = '#ffffff'
      context.lineWidth = 2 * size
      context.stroke()
    }
  }
  const lift = (spot: Required<Spot>) => (space ? spot : { ...spot, z: 0 })
  // Every flight up to now, the newest the brightest.
  const flights = flownUntil(path, at)
  // A ball that came down has its whole way: the one that won the point stays bright.
  const landed = path.landing !== null && at >= path.landing.at
  const newest = landed ? 1 : lineStrength(path, at)
  flights.forEach((spots, index) => {
    const age = flights.length - 1 - index
    // Old ones keep a trace; the newest goes with the ball when that is lost.
    const strength = age ? Math.max(0.14, 0.62 - age * 0.24) : 0.18 + 0.82 * newest
    if (space && age < 2) {
      // Its shadow on the floor tells where above the court the ball was.
      context.globalAlpha = strength * 0.6
      context.strokeStyle = '#000000'
      context.lineWidth = 3 * size
      line(spots.map(spot => ({ ...spot, z: 0 })))
      context.stroke()
    }
    context.strokeStyle = BALL
    context.lineCap = context.lineJoin = 'round'
    for (const stretch of stretches(spots)) {
      // Thinner where the ball could not be seen.
      context.globalAlpha = strength * (stretch.guessed ? 0.55 : 1)
      context.lineWidth = (age ? 2 : 3.5) * size * (stretch.guessed ? 0.7 : 1)
      line(stretch.spots.map(lift))
      context.stroke()
    }
    context.lineCap = 'butt'
    context.globalAlpha = 1
    const place = project(lift(spots[0]!))
    if (!place) return
    context.beginPath()
    context.arc(place.x, place.y, (age ? 3 : 4.5) * size, 0, 7)
    context.fillStyle = '#ffffff'
    context.globalAlpha = Math.max(0.25, 1 - age * 0.3)
    context.fill()
    context.globalAlpha = 1
  })
  const down = path.landing && at >= path.landing.at ? project({ ...path.landing, z: 0 }) : null
  if (down) {
    context.beginPath()
    context.ellipse(down.x, down.y, 13 * size, 7 * size, 0, 0, 7)
    context.strokeStyle = BALL
    context.lineWidth = 2.5 * size
    // Not seen, only calculated: that has to be told at once from a place that was measured.
    const { guessed } = path.landing!
    if (guessed) context.setLineDash([5 * size, 4 * size])
    context.stroke()
    context.setLineDash([])
    context.fillStyle = '#ffffff'
    context.font = `600 ${20 * size}px system-ui, sans-serif`
    context.textAlign = 'center'
    context.fillText(guessed ? '推估落點' : '落點', down.x, down.y + 28 * size)
  }
  const ball = ballSpot(path, at)
  if (!ball) return
  context.globalAlpha = ball.strength
  const ground = project({ ...ball, z: 0 })
  const place = project(lift(ball))
  if (!ground || !place) {
    context.globalAlpha = 1
    return
  }
  if (space) {
    context.beginPath()
    context.ellipse(ground.x, ground.y, 8 * size, 3.5 * size, 0, 0, 7)
    context.fillStyle = '#00000090'
    context.fill()
    context.beginPath()
    context.moveTo(ground.x, ground.y)
    context.lineTo(place.x, place.y)
    context.strokeStyle = '#ffffff45'
    context.lineWidth = 1.5 * size
    context.stroke()
  }
  const old = ballSpot(path, at - TRAIL_S / 10)
  const tail = old && project(lift(old))
  if (tail) {
    context.beginPath()
    context.moveTo(tail.x, tail.y)
    context.lineTo(place.x, place.y)
    context.strokeStyle = '#ffe58a'
    context.lineWidth = 7 * size
    context.lineCap = 'round'
    context.stroke()
    context.lineCap = 'butt'
  }
  const radius = Math.max(6 * size, 0.2 * place.scale)
  const shine = context.createRadialGradient(
    place.x - radius * 0.35,
    place.y - radius * 0.4,
    radius * 0.1,
    place.x,
    place.y,
    radius,
  )
  shine.addColorStop(0, '#fff3c4')
  shine.addColorStop(0.5, BALL)
  shine.addColorStop(1, '#b98a17')
  context.beginPath()
  context.arc(place.x, place.y, radius, 0, 7)
  context.fillStyle = shine
  context.fill()
  context.globalAlpha = 1
}

type Line = (spots: Spot[], close?: boolean) => void
function drawNet(context: CanvasRenderingContext2D, line: Line, size: number) {
  const upright = (y: number, from: number, to: number) => {
    line([
      { x: 0, y, z: from },
      { x: 0, y, z: to },
    ])
    context.stroke()
  }
  line(
    [
      { x: 0, y: -HALF_WIDTH, z: NET_BOTTOM },
      { x: 0, y: HALF_WIDTH, z: NET_BOTTOM },
      { x: 0, y: HALF_WIDTH, z: NET_TOP },
      { x: 0, y: -HALF_WIDTH, z: NET_TOP },
    ],
    true,
  )
  context.fillStyle = '#ffffff14'
  context.fill()
  context.strokeStyle = '#ffffff2e'
  context.lineWidth = size
  for (let y = -HALF_WIDTH; y <= HALF_WIDTH; y += 0.75) upright(y, NET_BOTTOM, NET_TOP)
  for (const z of [NET_BOTTOM, (NET_BOTTOM + NET_TOP) / 2]) {
    line([
      { x: 0, y: -HALF_WIDTH, z },
      { x: 0, y: HALF_WIDTH, z },
    ])
    context.stroke()
  }
  context.strokeStyle = '#aab3be'
  context.lineWidth = 2 * size
  for (const y of [-HALF_WIDTH - 0.6, HALF_WIDTH + 0.6]) upright(y, 0, NET_TOP + 0.1)
  context.strokeStyle = '#ffffff'
  context.lineWidth = 3 * size
  line([
    { x: 0, y: -HALF_WIDTH - 0.6, z: NET_TOP },
    { x: 0, y: HALF_WIDTH + 0.6, z: NET_TOP },
  ])
  context.stroke()
}
