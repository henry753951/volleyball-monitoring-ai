import { spotlight } from '../lib/twin/graphics'
import type { paintMesh } from '../lib/twin/renderer'
/** World metres. +x runs along the 18 m side, +y towards the sideline camera, +z up. */
export interface MotionFigureInput {
  joints: number[][]
  ground: number[]
  ball: number[] | null
  trail: number[][]
  /** Horizontal orbit in degrees. Zero is the locked side view. */
  angle: number
  skeleton: boolean
  projection: boolean
  zoom: number
  color: string
  jersey?: string | null
  impact?: number
  word?: string
  render?: typeof paintMesh
}

type Point = [number, number, number]
type Paint = string | CanvasGradient
type Project = (p: Point) => Point
type Context = CanvasRenderingContext2D
const TAU = 2 * Math.PI
const edges = [
  [5, 6],
  [5, 7],
  [7, 9],
  [6, 8],
  [8, 10],
  [5, 11],
  [6, 12],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
] as const

function valid(p: number[] | null | undefined): p is Point {
  return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])
}
function mix(a: Point, b: Point, t = 0.5): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function line(ctx: Context, a: Point, b: Point, color: Paint, width: number) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(a[0], a[1])
  ctx.lineTo(b[0], b[1])
  ctx.stroke()
}

function oval(ctx: Context, p: Point, rx: number, ry: number, paint: Paint) {
  ctx.beginPath()
  ctx.ellipse(p[0], p[1], rx, ry, 0, 0, TAU)
  ctx.fillStyle = paint
  ctx.fill()
}

function polygon(ctx: Context, vertices: Point[], paint: Paint) {
  ctx.beginPath()
  for (const p of vertices) ctx.lineTo(p[0], p[1])
  ctx.closePath()
  ctx.fillStyle = paint
  ctx.fill()
}

function floor(ctx: Context, width: number, height: number, project: Project, scale: number) {
  const p = (x: number, y: number) => project([x, y, 0])
  const corners = [p(0, 0), p(18, 0), p(18, 9), p(0, 9)]
  const surface = ctx.createLinearGradient(0, 0, 0, height)
  surface.addColorStop(0, '#163048')
  surface.addColorStop(1, '#1c626c')
  polygon(ctx, corners, surface)
  for (let x = 1; x < 18; x++) line(ctx, p(x, 0), p(x, 9), '#97eef51c', scale * 0.006)
  for (let y = 1; y < 9; y++) line(ctx, p(0, y), p(18, y), '#97eef51c', scale * 0.006)
  for (const x of [6, 9, 12]) line(ctx, p(x, 0), p(x, 9), '#c2eef18c', scale * 0.022)
  for (const [i, a] of corners.entries())
    line(ctx, a, corners[(i + 1) % 4]!, '#dafffcac', scale * 0.025)
}

function tint(hex: string, level: number) {
  const rgb = Number.parseInt(hex.slice(1), 16)
  const channel = (n: number) => {
    const x = (rgb >> n) & 255
    return Math.round(level < 0 ? x * (1 + level) : x + (255 - x) * level)
  }
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`
}

/** Rounded, tapered segments retain their thickness when viewed along the bone. */
function segment(ctx: Context, a: Point, b: Point, r: number, s: number, hex: string) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const length = Math.hypot(dx, dy)
  const x = length ? dy / length : 1
  const y = length ? -dx / length : 0
  const side = (p: Point, d: number): Point => [p[0] + x * d, p[1] + y * d, p[2]]
  const left = side(a, r),
    right = side(a, -r)
  const paint = ctx.createLinearGradient(left[0], left[1], right[0], right[1])
  const lit = x + y < 0
  paint.addColorStop(0, tint(hex, lit ? -0.06 : -0.52))
  paint.addColorStop(lit ? 0.24 : 0.76, tint(hex, 0.23))
  paint.addColorStop(1, tint(hex, lit ? -0.52 : -0.06))
  polygon(ctx, [left, right, side(b, -s), side(b, s)], paint)
  oval(ctx, a, r, r, paint)
  oval(ctx, b, s, s, paint)
}

/** The shoulder and hip widths foreshorten independently as the torso twists. */
function jersey(ctx: Context, p: Point[], scale: number, color: string) {
  const shoulder = mix(p[5]!, p[6]!),
    hip = mix(p[11]!, p[12]!)
  const width = (i: number, thickness: number) =>
    Math.hypot((p[i]![0] - p[i + 1]![0]) / 2, thickness * scale)
  const top = width(5, 0.11),
    bottom = width(11, 0.105)
  const length = Math.hypot(hip[0] - shoulder[0], hip[1] - shoulder[1])
  ctx.save()
  ctx.translate(shoulder[0], shoulder[1])
  ctx.rotate(Math.atan2(shoulder[0] - hip[0], hip[1] - shoulder[1]))
  const shade = ctx.createLinearGradient(-top, 0, top, 0)
  shade.addColorStop(0, tint(color, -0.22))
  shade.addColorStop(0.24, tint(color, 0.2))
  shade.addColorStop(0.68, color)
  shade.addColorStop(1, tint(color, -0.52))
  // The shell deliberately overlaps the sleeves and waistband at full stretch.
  ctx.beginPath()
  ctx.moveTo(-top, 0)
  ctx.quadraticCurveTo(0, -0.15 * scale, top, 0)
  ctx.bezierCurveTo(top * 1.18, length * 0.28, bottom * 0.84, length * 0.56, bottom, length)
  ctx.quadraticCurveTo(0, length + 0.07 * scale, -bottom, length)
  ctx.bezierCurveTo(-bottom * 0.84, length * 0.56, -top * 1.18, length * 0.28, -top, 0)
  ctx.fillStyle = shade
  ctx.fill()
  ctx.clip()
  for (const sign of [-1, 1]) {
    polygon(
      ctx,
      [
        [top * sign, 0, 0],
        [bottom * sign, length, 0],
        [0.76 * bottom * sign, length, 0],
        [0.85 * top * sign, 0.34 * length, 0],
      ],
      '#09203555',
    )
  }
  line(ctx, [-top, 0, 0], [top, 0, 0], '#ffffff45', 0.021 * scale)
  line(ctx, [-0.058 * scale, 0, 0], [0.058 * scale, 0, 0], '#112638', 0.05 * scale)
  ctx.restore()
}

function volleyball(ctx: Context, p: Point, r: number) {
  const [x, y] = p
  ctx.save()
  oval(ctx, p, r, r, '#ffdc38')
  ctx.clip()
  ctx.translate(x, y)
  ctx.scale(r, r)
  for (let i = 0; i < 3; i++) {
    ctx.rotate(TAU / 3)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(0.34, 0.06, 0.84, 0.36, 1.1, 0.85)
    ctx.lineTo(1.12, 0.29)
    ctx.quadraticCurveTo(0.52, -0.2, 0, 0)
    ctx.fillStyle = '#1256ad'
    ctx.fill()
  }
  const gloss = ctx.createRadialGradient(-0.38, -0.45, 0.02, 0, 0, 1)
  gloss.addColorStop(0, '#ffffffbf')
  gloss.addColorStop(0.48, '#ffffff00')
  gloss.addColorStop(1, '#16152788')
  ctx.fillStyle = gloss
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}

function athlete(
  ctx: Context,
  p: Point[],
  scale: number,
  input: MotionFigureInput,
  ball: Point | null,
) {
  const color = /^#[\da-f]{6}$/i.test(input.color) ? input.color : '#38aad6'
  const skin = '#d69d78',
    shorts = '#223550',
    shoe = '#e8f5fa'
  const shoulder = mix(p[5]!, p[6]!),
    hip = mix(p[11]!, p[12]!)
  const head = mix(p[3]!, p[4]!)
  const layers: { depth: number; draw: () => void }[] = []
  function limb(a: Point, b: Point, r: number, s: number, paint: string, offset = 0) {
    layers.push({
      depth: (a[2] + b[2]) / 2 + offset,
      draw: () => segment(ctx, a, b, r * scale, s * scale, paint),
    })
  }
  limb(shoulder, head, 0.069, 0.058, skin, -0.04)
  layers.push({ depth: (shoulder[2] + hip[2]) / 2, draw: () => jersey(ctx, p, scale, color) })
  layers.push({
    depth: head[2],
    draw: () => {
      const face = ctx.createLinearGradient(
        head[0] - 0.1 * scale,
        head[1],
        head[0] + 0.1 * scale,
        head[1],
      )
      face.addColorStop(0, tint(skin, 0.19))
      face.addColorStop(0.55, skin)
      face.addColorStop(1, tint(skin, -0.4))
      oval(ctx, head, 0.098 * scale, 0.122 * scale, face)
      const nose = p[0]!
      const hair = mix(head, nose, -0.28)
      hair[1] -= 0.066 * scale
      oval(ctx, hair, 0.102 * scale, 0.074 * scale, '#1c2330')
    },
  })
  for (const side of [0, 1]) {
    const root = p[5 + side]!,
      elbow = p[7 + side]!,
      wrist = p[9 + side]!
    const pelvis = p[11 + side]!,
      knee = p[13 + side]!,
      ankle = p[15 + side]!
    const cuff = mix(root, elbow, 0.34),
      hem = mix(pelvis, knee, 0.38)
    limb(root, cuff, 0.081, 0.067, color)
    limb(cuff, elbow, 0.057, 0.046, skin)
    limb(elbow, wrist, 0.05, 0.031, skin)
    limb(wrist, mix(elbow, wrist, 1.34), 0.033, 0.041, skin)
    limb(hip, pelvis, 0.105, 0.093, shorts)
    limb(pelvis, hem, 0.102, 0.09, shorts)
    limb(hem, knee, 0.077, 0.055, skin)
    const sock = mix(knee, ankle, 0.71)
    limb(knee, sock, 0.062, 0.04, skin)
    limb(mix(pelvis, knee, 0.92), mix(knee, ankle, 0.14), 0.065, 0.062, shorts, 0.045)
    limb(sock, ankle, 0.045, 0.039, shoe, 0.03)
    const foot: Point = [ankle[0], ankle[1] + 0.043 * scale, ankle[2]]
    // COCO ends at the ankles. Use the hip axis for the schematic shoe direction.
    const horizontal = (p[12]![0] - p[11]![0]) / scale,
      depth = p[12]![2] - p[11]![2]
    const span = Math.hypot(horizontal, depth) || 1
    const toe: Point = [foot[0] + (0.14 * scale * depth) / span, foot[1] + 0.01 * scale, foot[2]]
    layers.push({
      depth: foot[2] + 0.035,
      draw: () => {
        segment(ctx, foot, toe, 0.055 * scale, 0.046 * scale, shoe)
        line(
          ctx,
          [foot[0], foot[1] + scale * 0.045, foot[2]],
          [toe[0], toe[1] + scale * 0.035, toe[2]],
          color,
          scale * 0.019,
        )
      },
    })
  }
  if (ball) layers.push({ depth: ball[2], draw: () => volleyball(ctx, ball, 0.105 * scale) })
  layers.sort((a, b) => a.depth - b.depth)
  for (const part of layers) part.draw()
}
function skeleton(ctx: Context, p: Point[], scale: number) {
  const head = mix(p[3]!, p[4]!),
    shoulder = mix(p[5]!, p[6]!)
  for (const [a, b] of edges) line(ctx, p[a]!, p[b]!, '#abffed', 0.012 * scale)
  line(ctx, head, shoulder, '#abffed', 0.012 * scale)
  for (const q of [head, ...p.slice(5)]) {
    oval(ctx, q, 0.025 * scale, 0.025 * scale, '#072836')
    oval(ctx, q, 0.016 * scale, 0.016 * scale, '#cbfff4')
  }
}

/** One independent frame. The caller owns playback time, pose smoothing and Mono sampling. */
export function drawMotionFigure(
  ctx: Context,
  width: number,
  height: number,
  input: MotionFigureInput,
): void {
  ctx.clearRect(0, 0, width, height)
  const joints = input.joints.slice(0, 17)
  if (
    width <= 0 ||
    height <= 0 ||
    !valid(input.ground) ||
    joints.length !== 17 ||
    !joints.every(valid)
  )
    return
  const angle = Number.isFinite(input.angle) ? ((input.angle % 360) * TAU) / 360 : 0
  const zoom = Number.isFinite(input.zoom) && input.zoom > 0 ? input.zoom : 1
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const pitch = (10 * Math.PI) / 180
  const rise = Math.sin(pitch),
    run = Math.cos(pitch)
  const [gx, gy] = input.ground
  // Orthographic follow keeps the player at a stable size even when the camera turns.
  const scale = Math.min(width / 3.1, height / 3.8) * zoom
  const focus = Math.max(1.04, Math.max(...joints.map(j => j[2])) * 0.5)
  // During a close-up keep the highest hand in frame, even if the floor leaves it.
  const reach = Math.max(
    ...joints.map(([x, y, z]) => z * run - ((x - gx) * s + (y - gy) * c) * rise),
  )
  const baseline = Math.max(
    height * 0.54 + Math.min(scale * focus * run, height * 0.36),
    (reach + 0.2) * scale + height * 0.035,
  )
  const project: Project = ([x, y, z]) => {
    const depth = (x - gx) * s + (y - gy) * c
    return [
      width / 2 + scale * ((x - gx) * c - (y - gy) * s),
      baseline + scale * (depth * rise - z * run),
      depth * run + (z - focus) * rise,
    ]
  }
  ctx.save()
  ctx.lineCap = 'round'
  spotlight(ctx, width, height, input.impact, input.word)
  floor(ctx, width, height, project, scale)
  const p = joints.map(project)
  const foot = project(input.ground)
  const shadow = ctx.createRadialGradient(foot[0], foot[1], 0, foot[0], foot[1], scale * 0.54)
  shadow.addColorStop(0, '#000a1899')
  shadow.addColorStop(1, '#000a1800')
  oval(ctx, foot, 0.54 * scale, 0.104 * scale, shadow)
  if (input.projection) {
    oval(ctx, foot, 0.315 * scale, 0.077 * scale, '#66fbe522')
    ctx.lineWidth = 0.012 * scale
    ctx.strokeStyle = '#69f7d5'
    ctx.stroke()
    oval(ctx, foot, 0.063 * scale, 0.019 * scale, '#abffed')
    ctx.setLineDash([0.034 * scale, 0.03 * scale])
    line(ctx, foot, mix(p[11]!, p[12]!), '#9ffff4bc', 0.009 * scale)
    ctx.setLineDash([])
  }
  const ball = valid(input.ball) ? project(input.ball) : null
  let previous: Point | null = null
  for (const [i, q] of input.trail.entries()) {
    const current = valid(q) ? project(q) : null
    if (previous && current) {
      const t = (i + 1) / input.trail.length
      line(ctx, previous, current, `rgba(255,218,84,${0.75 * t})`, scale * (0.01 + 0.025 * t))
    }
    previous = current
  }
  if (input.render?.(ctx, width, height, scale, baseline, pitch, input)) {
    if (ball) volleyball(ctx, ball, 0.105 * scale)
  } else athlete(ctx, p, scale, input, ball)
  if (input.skeleton) skeleton(ctx, p, scale)
  ctx.restore()
}
