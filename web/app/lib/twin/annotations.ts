import type { Segments, Polygons } from '../../composables/useMotionMedia'
import {
  motionLabels,
  motionSegments,
  type MotionPerson,
  type MotionMedia,
  type MotionScope,
  type MotionOptions,
  type MotionFrame,
} from '../../utils/motionLayers'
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

/** Paint only in source space. The image, joints and masks share one crop transform. */
export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  {
    scale,
    dx,
    dy,
    w,
    h,
    ratio,
    m,
    idx,
    fr,
    p,
    o,
    scope,
    seg,
    focus,
    hasPanels,
    inset,
  }: {
    scale: number
    dx: number
    dy: number
    w: number
    h: number
    ratio: number
    m: MotionMedia
    idx: number
    fr: MotionFrame
    p: MotionPerson | null
    o: MotionOptions
    scope: MotionScope
    seg?: Segments | null
    focus?: number | null
    hasPanels: boolean
    inset: { left: number; top: number; w: number; h: number } | null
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
  const masks = motionSegments(o, scope)
  if (seg && o.view === 'video') {
    if (masks.court) polygon(seg.court, '#67ebc9a0', false)
    if (masks.net) polygon(seg.net, '#a5cfff35', true)
    if (masks.ball) polygon(seg.ball, '#ffe186', false)
  }
  const labels: { lines: string[]; color: string; x: number; top: number; bottom: number }[] = []
  function person(person: MotionPerson) {
    const selected = person.sourceId === p?.sourceId
    const color = selected ? '#ffe58d' : '#7fffe1'
    if (masks.people && seg && o.view === 'video') {
      const parts = o.parts && seg.parts?.[person.sourceId]
      if (parts) {
        for (const [i, path] of Object.entries(parts))
          polygon(path, (colors[Number(i) - 1] ?? color) + '9c', true)
      } else polygon(seg.people[person.sourceId], color + '52', true)
      polygon(seg.people[person.sourceId], color, false)
    }
    {
      const [l = 0, t = 0, r = 0, b = 0] = person.box
      if (o.motionBoxes) {
        ctx.strokeStyle = color
        ctx.lineWidth = unit
        ctx.strokeRect(l, t, r - l, b - t)
      }
      // The focus has a dedicated card. Use compact identities for the rest
      // of the team instead of multiplying five rows of text by twelve.
      const lines =
        o.everyone && o.view === 'video'
          ? motionLabels(person, {
              ...o,
              body: false,
              lift: false,
              groundXY: false,
              confidence: false,
              action: !selected && o.action && w / ratio > 950,
            }).slice(0, 2)
          : []
      if (lines.length) {
        const label = {
          lines,
          color,
          x: dx + ((l + r) * scale) / 2,
          top: dy + t * scale,
          bottom: dy + b * scale,
        }
        if (selected) labels.unshift(label)
        else labels.push(label)
      }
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
  if (!labels.length) return
  // Labels stay the same size when the camera follows a player. Place the
  // focused player first, moving crowded neighbours to a free row.
  ctx.save()
  const font = Math.max(11 * ratio, w / 95)
  const row = Math.ceil(font * 1.3)
  const gap = Math.ceil(font * 0.32)
  ctx.font = '600 ' + font + 'px system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  const taken: { left: number; right: number; top: number; bottom: number }[] = []
  const limit = hasPanels ? h * 0.75 : h
  if (inset) {
    const { left, top, w: mw, h: mh } = inset
    taken.push({
      left: left * ratio,
      top: top * ratio,
      right: (left + mw) * ratio,
      bottom: (top + mh) * ratio,
    })
  }
  for (const label of labels) {
    const width =
      Math.ceil(Math.max(...label.lines.map(line => ctx.measureText(line).width))) + gap * 2
    const height = label.lines.length * row + gap
    const center = Math.max(gap, Math.min(w - width - gap, label.x - width / 2))
    if (width + 2 * gap > w || label.bottom < 0 || label.top > h) continue
    const above = label.top - height - gap
    const below = label.bottom + gap
    const side = Math.max(gap, Math.min(limit - height, label.top))
    const candidates: [number, number][] = [
      [center, above],
      [center, below],
      [center, above - height - gap],
      [center, below + height + gap],
      [center, above - 2 * (height + gap)],
      [label.x + row * 2, side],
      [label.x - row * 2 - width, side],
      [center, gap],
    ]
    const place = candidates.find(
      ([x, y]) =>
        x >= gap &&
        x + width <= w - gap &&
        y >= (hasPanels ? h * 0.23 : gap) &&
        y + height <= limit &&
        !taken.some(
          r =>
            r.right + gap > x &&
            r.left < x + width + gap &&
            r.bottom + gap > y &&
            r.top < y + height + gap,
        ),
    )
    if (!place) continue
    const [left, top] = place
    taken.push({ left, right: left + width, top, bottom: top + height })
    const anchor = top >= label.bottom ? label.bottom : label.top
    ctx.beginPath()
    ctx.moveTo(label.x, anchor)
    ctx.lineTo(
      Math.max(left, Math.min(label.x, left + width)),
      Math.max(top, Math.min(anchor, top + height)),
    )
    ctx.strokeStyle = label.color
    ctx.lineWidth = Math.max(1, ratio)
    ctx.stroke()
    ctx.fillStyle = '#071923e8'
    ctx.beginPath()
    ctx.roundRect(left, top, width, height, gap)
    ctx.fill()
    ctx.fillStyle = label.color
    label.lines.forEach((line, i) =>
      ctx.fillText(line, left + gap, top + gap / 2 + (i + 0.5) * row),
    )
  }
  ctx.restore()
}
