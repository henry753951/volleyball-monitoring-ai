import { glide } from './graphics'

/** Whom the replay is about, in the colour of the team. */
export interface HeroMark {
  color: string
  ink: string
  jersey: string | null
  name: string | null
}
type Point = readonly [number, number]

const area = (points: readonly Point[]) =>
  Math.abs(
    points.reduce((sum, [x, y], index) => {
      const [nx, ny] = points[(index + 1) % points.length]!
      return sum + x * ny - nx * y
    }, 0) / 2,
  )

/** A body is one shape: specks beside it and holes of a few pixels only flicker. */
const SPECK = 0.05
export function bodyShapes(shapes: readonly (readonly Point[])[]) {
  const sized = shapes
    .filter(points => points.length > 4)
    .map(points => ({ points, size: area(points) }))
  const largest = Math.max(0, ...sized.map(item => item.size))
  return sized.filter(item => item.size >= largest * SPECK).map(item => item.points)
}

/** The corners of a mask are pixels, not a body: every corner becomes a bend. */
function smooth(points: readonly Point[]) {
  const path = new Path2D()
  const between = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const start = between(points.at(-1)!, points[0]!)
  path.moveTo(...start)
  points.forEach((point, index) => {
    path.quadraticCurveTo(...point, ...between(point, points[(index + 1) % points.length]!))
  })
  path.closePath()
  return path
}
/** From wide and faint to narrow and bright: light, without a filter that would cost frames. */
const GLOW = [
  [0.05, 0.05],
  [0.037, 0.07],
  [0.026, 0.1],
  [0.017, 0.15],
  [0.0095, 0.26],
] as const
/**
 * A soft light in the colour of the team around the key player. It lies only outside the body:
 * face, shirt and ball stay as they were filmed. `now` is the time of the show.
 */
export function drawAura(
  ctx: CanvasRenderingContext2D,
  shapes: readonly (readonly Point[])[],
  hero: HeroMark,
  now: number,
  strength: number,
  /** The moment of the hit, from 0 to 1. */
  struck: number,
) {
  const body = bodyShapes(shapes)
  if (!body.length || strength <= 0) return
  const { width, height: h } = ctx.canvas
  const paths = body.map(smooth)
  const outside = new Path2D()
  for (const path of paths) outside.addPath(path)
  outside.rect(0, 0, width, h)
  const power = 1 + 0.35 * struck
  ctx.save()
  ctx.clip(outside, 'evenodd')
  // The others step back evenly. No cone of light, no dark corners.
  ctx.globalAlpha = 0.22 * strength
  ctx.fillStyle = '#060a12'
  ctx.fillRect(0, 0, width, h)
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'lighter'
  const breath = 0.92 + 0.08 * Math.sin(now * 3)
  ctx.strokeStyle = hero.color
  for (const [size, alpha] of GLOW) {
    ctx.globalAlpha = Math.min(1, alpha * strength * breath * power)
    ctx.lineWidth = h * size * 2 * power
    for (const path of paths) ctx.stroke(path)
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 0.85 * strength
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = h * 0.0042 * power
  for (const path of paths) ctx.stroke(path)
  ctx.restore()
}

/** Number and family name above the head. It goes with the player, so nobody has to look for them. */
export function drawHeroTag(
  ctx: CanvasRenderingContext2D,
  shapes: readonly (readonly Point[])[],
  hero: HeroMark,
  strength: number,
) {
  const points = bodyShapes(shapes).flat()
  if (!points.length || (!hero.jersey && !hero.name) || strength <= 0) return
  const { width, height: h } = ctx.canvas
  const top = Math.min(...points.map(point => point[1]))
  const xs = points.map(point => point[0])
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2
  const size = h * 0.034
  const tall = size * 1.5
  const family = "'Archivo Variable', 'Noto Sans TC Variable', system-ui, sans-serif"
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = `820 ${size * 1.08}px ${family}`
  const number = hero.jersey ? Math.max(tall, ctx.measureText(hero.jersey).width + size * 0.7) : 0
  const numberFont = ctx.font
  ctx.font = `700 ${size * 0.82}px ${family}`
  const name = hero.name ? ctx.measureText(hero.name).width + size * 0.95 : 0
  const x = Math.max(
    h * 0.02,
    Math.min(width - number - name - h * 0.02, middle - (number + name) / 2),
  )
  const lift = (1 - glide(strength)) * size * 0.8
  const y = Math.max(h * 0.2, top - tall - h * 0.05) + lift
  ctx.globalAlpha = strength
  ctx.fillStyle = '#0b0d10'
  ctx.fillRect(x + number, y, name, tall)
  ctx.fillStyle = hero.color
  ctx.fillRect(x, y, number, tall)
  ctx.beginPath()
  ctx.moveTo(middle - size * 0.3, y + tall)
  ctx.lineTo(middle + size * 0.3, y + tall)
  ctx.lineTo(middle, y + tall + size * 0.36)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  if (hero.name) ctx.fillText(hero.name, x + number + size * 0.45, y + tall / 2 + size * 0.03)
  if (hero.jersey) {
    ctx.font = numberFont
    ctx.fillStyle = hero.ink
    ctx.textAlign = 'center'
    ctx.fillText(hero.jersey, x + number / 2, y + tall / 2 + size * 0.04)
  }
  ctx.restore()
}
