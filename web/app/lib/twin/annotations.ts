import type { Segments, Polygons } from '~/composables/replay/useMotionMedia'
import {
  type MotionPerson,
  type MotionMedia,
  type MotionOptions,
  type MotionFrame,
} from '~/utils/replay/motionLayers'
import { stablePose } from './refine'
const links = [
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
const colors = ['#ffc875', '#57e2bf', '#90bfff', '#ed9cde', '#70cbfd', '#bfadfe']

/** A picture with less floor than this is a close-up, where the model takes scraps for the court. */
const LEAST_FLOOR = 0.12
const LEAST_PIECE = 0.001
const areaOf = (path: number[][]) =>
  Math.abs(
    path.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = path[(index + 1) % path.length]!
      return sum + x! * nextY! - nextX! * y!
    }, 0),
  ) / 2
/** The floor that can be seen, with the players left out of it; nothing in a close-up. */
export function floorOf(paths: Polygons, picture: number): Polygons {
  const largest = Math.max(0, ...paths.map(areaOf))
  return largest < LEAST_FLOOR * picture
    ? []
    : paths.filter(path => areaOf(path) >= LEAST_PIECE * picture)
}

/** Paint only in source space. The image, joints and masks share one crop transform. */
export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  {
    scale,
    dx,
    dy,
    ratio,
    m,
    idx,
    fr,
    p,
    o,
    seg,
    focus,
  }: {
    scale: number
    dx: number
    dy: number
    ratio: number
    m: MotionMedia
    idx: number
    fr: MotionFrame
    p: MotionPerson | null
    o: MotionOptions
    seg?: Segments | null
    focus?: number | null
  },
) {
  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, dx, dy)
  const unit = Math.max((1.2 * ratio) / scale, 1.35)
  function polygon(paths: Polygons | undefined, color: string, fill: boolean) {
    if (!paths?.length) return
    ctx.beginPath()
    for (const path of paths) {
      path.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x!, y!)
        else ctx.lineTo(x!, y!)
      })
      ctx.closePath()
    }
    if (fill) {
      ctx.fillStyle = color
      ctx.fill('evenodd')
    } else {
      ctx.strokeStyle = color
      ctx.lineWidth = unit
      ctx.stroke()
    }
  }
  if (seg && o.view === 'video') {
    if (o.maskCourt) polygon(floorOf(seg.court, m.width * m.height), '#67ebc933', true)
    if (o.maskNet) polygon(seg.net, '#a5cfff35', true)
    if (o.maskBall) polygon(seg.ball, '#ffe186', false)
  }
  function person(person: MotionPerson) {
    // Nobody is to be seen there in the picture.
    if (person.held) return
    const selected = person.sourceId === p?.sourceId
    const color = selected ? '#ffe58d' : '#7fffe1'
    if (o.masks && seg && o.view === 'video') {
      const parts = o.parts && seg.parts?.[person.sourceId]
      if (parts) {
        for (const [i, path] of Object.entries(parts))
          polygon(path, (colors[Number(i) - 1] ?? color) + '9c', true)
      } else polygon(seg.people[person.sourceId], color + '52', true)
      polygon(seg.people[person.sourceId], color, false)
    }
    if (o.motionBoxes) {
      const [l = 0, t = 0, r = 0, b = 0] = person.box
      ctx.strokeStyle = color
      ctx.lineWidth = unit
      ctx.strokeRect(l, t, r - l, b - t)
    }
    if (o.skeleton) {
      ctx.lineWidth = unit * 1.45
      ctx.strokeStyle = color
      ctx.beginPath()
      for (const [a, b] of links) {
        const from = person.uv[a],
          to = person.uv[b]
        if (!from || !to) continue
        ctx.moveTo(from[0]!, from[1]!)
        ctx.lineTo(to[0]!, to[1]!)
      }
      ctx.stroke()
      for (const [x, y] of person.uv.slice(5)) {
        ctx.beginPath()
        ctx.arc(x!, y!, unit * 1.6, 0, Math.PI * 2)
        ctx.fillStyle = '#10232b'
        ctx.fill()
        ctx.strokeStyle = color
        ctx.lineWidth = unit * 0.8
        ctx.stroke()
      }
    }
    if (o.projection && person.foot) {
      ctx.beginPath()
      ctx.ellipse(person.foot[0]!, person.foot[1]!, unit * 8, unit * 3.3, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#081c2c99'
      ctx.fill()
      ctx.lineWidth = unit * 1.5
      ctx.strokeStyle = color
      ctx.stroke()
    }
  }
  if (o.view === 'video' && o.everyone && focus == null) {
    const smooth = o.smooth && (o.skeleton || o.projection || o.motionBoxes || o.groundXY || o.lift)
    for (const other of fr.people) person(smooth ? stablePose(m.frames, idx, other) : other)
  } else if (p) person(p)
  ctx.restore()
}
