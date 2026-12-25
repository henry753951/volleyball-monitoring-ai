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
  },
) {
  const space = path.kind === 'space'
  const project = projector(camera)
  const line = (spots: Spot[], close = false) => {
    context.beginPath()
    for (const spot of spots) {
      const point = project(spot)
      if (point) context.lineTo(point.x, point.y)
    }
    if (close) context.closePath()
  }
  const half = (from: number, to: number, color: string) => {
    line(
      [
        { x: from, y: -HALF_WIDTH },
        { x: to, y: -HALF_WIDTH },
        { x: to, y: HALF_WIDTH },
        { x: from, y: HALF_WIDTH },
      ],
      true,
    )
    context.fillStyle = `${color}38`
    context.fill()
    context.strokeStyle = '#ffffffd0'
    context.lineWidth = 2.5 * size
    context.stroke()
  }
  half(-HALF_LENGTH, 0, left)
  half(0, HALF_LENGTH, right)
  context.strokeStyle = '#ffffff70'
  context.lineWidth = 1.5 * size
  for (const x of [-3, 3]) {
    line([
      { x, y: -HALF_WIDTH },
      { x, y: HALF_WIDTH },
    ])
    context.stroke()
  }
  if (space) {
    line(
      [
        { x: 0, y: -HALF_WIDTH, z: NET_BOTTOM },
        { x: 0, y: HALF_WIDTH, z: NET_BOTTOM },
        { x: 0, y: HALF_WIDTH, z: NET_TOP },
        { x: 0, y: -HALF_WIDTH, z: NET_TOP },
      ],
      true,
    )
    context.fillStyle = '#ffffff30'
    context.fill()
    context.strokeStyle = '#ffffff'
    context.stroke()
  }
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
  const newest = lineStrength(path, at)
  flights.forEach((spots, index) => {
    const age = flights.length - 1 - index
    context.strokeStyle = '#f7cf47'
    context.lineWidth = (age ? 2.5 : 4) * size
    // Old ones keep a trace; the newest goes with the ball when that is lost.
    context.globalAlpha = age ? Math.max(0.18, 0.9 - age * 0.28) : 0.18 + 0.72 * newest
    for (const stretch of stretches(spots)) {
      context.setLineDash(stretch.guessed ? [7 * size, 7 * size] : [])
      line(stretch.spots.map(lift))
      context.stroke()
    }
    context.setLineDash([])
    context.globalAlpha = 1
    const place = project(lift(spots[0]!))
    if (!place) return
    context.beginPath()
    context.arc(place.x, place.y, (age ? 4 : 6) * size, 0, 7)
    context.fillStyle = '#ffffff'
    context.globalAlpha = Math.max(0.3, 1 - age * 0.2)
    context.fill()
    context.globalAlpha = 1
  })
  const down = path.landing && at >= path.landing.at ? project({ ...path.landing, z: 0 }) : null
  if (down) {
    context.beginPath()
    context.ellipse(down.x, down.y, 13 * size, 7 * size, 0, 0, 7)
    context.strokeStyle = '#f7cf47'
    context.lineWidth = 3 * size
    context.stroke()
    context.fillStyle = '#ffffff'
    context.font = `600 ${20 * size}px system-ui, sans-serif`
    context.textAlign = 'center'
    context.fillText('落點', down.x, down.y + 28 * size)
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
    context.lineWidth = 9 * size
    context.lineCap = 'round'
    context.stroke()
    context.lineCap = 'butt'
  }
  context.beginPath()
  context.arc(place.x, place.y, 9 * size, 0, 7)
  // A ring instead of a ball where the place is only calculated.
  context.fillStyle = ball.guessed ? '#f7cf4740' : '#f7cf47'
  context.fill()
  context.strokeStyle = ball.guessed ? '#f7cf47' : '#14171c'
  context.lineWidth = (ball.guessed ? 3 : 2) * size
  context.stroke()
  context.globalAlpha = 1
}
