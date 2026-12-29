import { arcHeat, type SpeedReading } from '../replay/hitSpeed'
import { calmed, drawLight, flashOf, impactFlash, presence } from '../replay/ballLight'
import { flightColor } from '../replay/hitColors'
import { inkOn } from '~/lib/match/shirtColors'
import {
  HALF_LENGTH,
  HALF_WIDTH,
  NET_BOTTOM,
  NET_TOP,
  projector,
  type CourtCamera,
  type Spot,
} from '~/lib/court/courtCamera'
import {
  ballSpot,
  flownUntil,
  lineStrength,
  type BallRoute,
  type FlownSpot,
} from '../stage/stageBallRoute'

const TRAIL_S = 0.5
const BALL = '#f7cf47'

export interface CourtFigure extends Spot {
  color: string
  jersey?: string | null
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
/** A court comes on in this time: from the net it is rolled out to both ends, then the balls fly. */
export const OPEN_S = 0.8
export function openCourt(camera: CourtCamera, clock: number): { project: Project; open: number } {
  const open = 1 - (1 - Math.min(1, Math.max(0, clock / OPEN_S))) ** 3
  const project = projector({ ...camera, distance: camera.distance * (1.35 - 0.35 * open) })
  if (open === 1) return { project, open }
  return {
    open,
    project: ({ x, y, z = 0 }) => {
      const spot = project({ x: x * open, y, z: z * open })
      return spot && { ...spot, scale: spot.scale * open }
    },
  }
}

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

/** A compact kit marker. The floor ellipse stays exactly on the observed player position. */
export function drawCourtFigure(
  ctx: CanvasRenderingContext2D,
  place: { x: number; y: number },
  { color, active, jersey }: Pick<CourtFigure, 'color' | 'active' | 'jersey'>,
  size: number,
) {
  ctx.save()
  ctx.translate(place.x, place.y)
  const scale = size * (active ? 1.12 : 1)
  ctx.scale(scale, scale)
  ctx.lineJoin = ctx.lineCap = 'round'
  const dark = '#111b29'
  const trim = inkOn(color)
  const oval = (x: number, y: number, rx: number, ry: number, paint: string) => {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI)
    ctx.fillStyle = paint
    ctx.fill()
  }
  oval(0, 0, 9, 3, '#08111e70')
  if (active) {
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  // Shorts and two feet, then bare forearms below the sleeves.
  for (const side of [-1, 1]) {
    oval(3.7 * side, -4, 3.1, 4.7, dark)
    oval(4.1 * side, -0.7, 2.7, 1.1, '#fff')
    oval(9 * side, -10, 1.9, 4.3, '#dfaa81')
  }
  ctx.beginPath()
  ctx.moveTo(-3, -21)
  ctx.quadraticCurveTo(-11, -20, -11.5, -14)
  ctx.lineTo(-7, -12.5)
  ctx.lineTo(-7, -6.5)
  ctx.quadraticCurveTo(0, -5, 7, -6.5)
  ctx.lineTo(7, -12.5)
  ctx.lineTo(11.5, -14)
  ctx.quadraticCurveTo(11, -20, 3, -21)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.strokeStyle = active ? '#fff' : dark
  ctx.lineWidth = active ? 1.6 : 1
  ctx.stroke()
  oval(0, -20.5, 4, 2.1, trim)
  oval(0, -23, 4.3, 4.6, '#e9b58b')
  oval(0, -24.6, 4.6, 3.9, dark)
  if (jersey) {
    ctx.font = "800 10px 'Archivo Variable', system-ui, sans-serif"
    ctx.fillStyle = trim
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(jersey, 0, -12, 12)
  }
  ctx.restore()
}

/** Draws the court and the ball at one moment of the clip. The canvas has to be empty. */
export function drawBallCourt(
  context: CanvasRenderingContext2D,
  {
    route: path,
    speedArc,
    at,
    camera,
    left,
    right,
    rendered = false,
    players = [],
    showNumbers = true,
    size = 1,
    names,
    glass = false,
  }: {
    route: BallRoute
    speedArc?: SpeedReading['samples']
    at: number
    camera: CourtCamera
    /** Colours of the teams on the two halves. */
    left: string
    right: string
    rendered?: boolean
    players?: readonly CourtFigure[]
    showNumbers?: boolean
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
  if (!rendered) drawCourt(context, project, { left, right, size, names, glass, net: space })
  // Near players overlap distant ones. Keep the current hitter readable at the net.
  const figures = players.flatMap(player => {
    const place = project(player)
    return place ? [{ player, place }] : []
  })
  figures.sort(
    (a, b) =>
      Number(!!a.player.active) - Number(!!b.player.active) || a.place.scale - b.place.scale,
  )
  for (const { player, place } of figures) {
    const scale = Math.min(size * 1.1, Math.max(size * 0.75, place.scale * 0.053))
    drawCourtFigure(context, place, showNumbers ? player : { ...player, jersey: null }, scale)
  }
  const lift = (spot: Required<Spot>) => (space ? spot : { ...spot, z: 0 })
  // Every flight up to now, the newest the brightest.
  const flights = flownUntil(path, at)
  // A ball that came down has its whole way: the one that won the point stays bright.
  const landed = path.landing !== null && at >= path.landing.at
  const ball = ballSpot(path, at)
  // Leave the depth-tested ball visible even at the exact contact frame.
  // Both the white contact disc and the tactical line would otherwise cover it.
  const live = rendered && space && ball ? project(ball) : null
  if (live) {
    context.save()
    context.beginPath()
    // Everything but the ball. The picture may be drawn in a scale of its own.
    context.rect(-10_000, -10_000, 20_000, 20_000)
    const radius = Math.max(3.5, 0.105 * live.scale) + 0.75
    context.moveTo(live.x + radius, live.y)
    context.arc(live.x, live.y, radius, 0, Math.PI * 2)
    context.clip('evenodd')
  }
  const newest = landed ? 1 : lineStrength(path, at)
  flights.forEach((spots, index) => {
    const calm = calmed(path.stops, index, at)
    const strength = index < flights.length - 1 ? presence(path.stops, index, at) : 1
    const clear = strength * (index < flights.length - 1 ? 1 : 0.2 + 0.8 * newest)
    if (space && calm < 1) {
      // Its shadow on the floor tells where above the court the ball was.
      context.globalAlpha = 0.24 * clear * (1 - calm)
      context.strokeStyle = '#000000'
      context.lineWidth = 2.5 * size
      line(spots.map(spot => ({ ...spot, z: 0 })))
      context.stroke()
    }
    // The way is a quiet line. What happens on it is told by the light below.
    context.strokeStyle = flightColor(path.stops[index]?.hit)
    context.lineCap = context.lineJoin = 'round'
    context.lineWidth = 2 * size
    for (const stretch of stretches(spots)) {
      // Fainter where the ball could not be seen.
      context.globalAlpha = 0.7 * clear * (stretch.guessed ? 0.55 : 1)
      line(stretch.spots.map(lift))
      context.stroke()
    }
    context.lineCap = 'butt'
    const place = project(lift(spots[0]!))
    if (!place) return
    context.beginPath()
    context.arc(place.x, place.y, 2.2 * size, 0, 7)
    context.fillStyle = '#ffffff'
    context.globalAlpha = 0.8 * clear
    context.fill()
    context.globalAlpha = 1
  })
  const heat = arcHeat(speedArc, at)
  flights.forEach((spots, index) => {
    const lit = spots.flatMap(spot => {
      const place = project(lift(spot))
      return place ? [{ x: place.x, y: place.y, ago: at - spot.at }] : []
    })
    drawLight(context, lit, path.stops[index]?.hit, { size: 6.5 * size, heat })
  })
  const struck = path.stops[flights.length - 1]
  const spot = struck && project(space ? struck : { ...struck, z: 0 })
  // Drawn for a stage of 1080 lines, so it takes the size of the marks here.
  if (spot) impactFlash(context, spot.x, spot.y, 330 * size, flashOf(struck, at))
  if (live) context.restore()
  const down = path.landing && at >= path.landing.at ? project({ ...path.landing, z: 0 }) : null
  if (down) {
    const { guessed, at: contact } = path.landing!
    context.save()
    // A brief expanding wave on impact, then a high-contrast target that stays
    // visible after the ball and its shadow have faded. Follow the media clock.
    const phase = Math.min(1, (at - contact) / 0.42)
    if (glass && phase < 1) {
      const radius = (15 + 18 * phase) * size
      context.beginPath()
      context.ellipse(down.x, down.y, radius, radius * 0.54, 0, 0, 7)
      context.globalAlpha = 1 - phase
      context.strokeStyle = '#ffffff'
      context.lineWidth = 2.5 * size
      context.stroke()
      context.globalAlpha = 1
    }
    context.beginPath()
    context.ellipse(down.x, down.y, 13 * size, 7 * size, 0, 0, 7)
    context.strokeStyle = '#08111ed9'
    context.lineWidth = 6 * size
    context.stroke()
    context.strokeStyle = BALL
    context.lineWidth = 3 * size
    // Not seen, only calculated: that has to be told at once from a place that was measured.
    if (guessed) context.setLineDash([5 * size, 4 * size])
    context.stroke()
    context.setLineDash([])
    context.fillStyle = '#ffffff'
    if (glass) {
      // The mini court has its own readout below the near baseline.
      context.beginPath()
      context.arc(down.x, down.y, 3.8 * size, 0, Math.PI * 2)
      context.fill()
    } else {
      context.font = `600 ${20 * size}px system-ui, sans-serif`
      context.textAlign = 'center'
      context.fillText(guessed ? '推估落點' : '落點', down.x, down.y + 28 * size)
    }
    context.restore()
  }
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
  if (rendered && space) {
    context.globalAlpha = 1
    return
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
