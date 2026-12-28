import type { Segments } from '../../composables/useMotionMedia'
import { motionPerson, type MotionMedia } from '../../utils/motionLayers'
import { glide, type film } from './graphics'
import type { Edit } from './refine'

/** Keep a transparent centre around the filmed ball and the projected 3D ball alike. */
export function impactFlash(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  t?: number,
) {
  if (t == null || t <= 0 || t >= 1 || !Number.isFinite(x + y)) return
  const open = 1 - (1 - t) ** 4
  ctx.save()
  ctx.translate(x, y)
  const scale = h / 1080
  ctx.scale(scale, scale)
  ctx.globalAlpha *= glide(t / 0.08) * (1 - glide((t - 0.32) / 0.68))
  ctx.lineJoin = 'round'
  for (let i = 0; i < 14; i++) {
    ctx.rotate(Math.PI / 7)
    const near = 34 + 18 * open + (i % 3) * 7
    const far = near + (i % 2 ? 36 : 92) * open * (1 - 0.13 * (i % 3))
    ctx.beginPath()
    ctx.moveTo(near, -3)
    ctx.lineTo(far, i % 2 ? -14 : 7)
    ctx.lineTo(near + 6, 6)
    ctx.closePath()
    ctx.strokeStyle = '#130d1d'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = i % 2 ? '#fff' : '#ffda39'
    ctx.fill()
  }
  ctx.rotate(t * 1.3)
  ctx.strokeStyle = '#fffbe2'
  ctx.lineWidth = 5 * (1 - t)
  for (const start of [0, Math.PI]) {
    ctx.beginPath()
    ctx.arc(0, 0, 30 + open * 44, start, start + 1.75)
    ctx.stroke()
  }
  ctx.restore()
}

/** Use only the instance in the presented source frame. A bridged pose can belong to a
 * different instance in this frame, so it must never borrow a neighbour's mask. */
export function impactMask(
  media: MotionMedia,
  index: number,
  seg: Segments | null | undefined,
  edit: Edit,
) {
  const track =
    edit.block && edit.script.decide > edit.script.hit && index >= edit.block.frame
      ? edit.block.trackId
      : edit.trackId
  if (!seg || track == null) return
  const person = motionPerson(media.frames, index, track)
  if (!person || person.id !== track || !media.frames[index]?.people.includes(person)) return
  return seg.people[person.sourceId]
}

export function filmImpact(
  ctx: CanvasRenderingContext2D,
  frame: ReturnType<typeof film>,
  media: MotionMedia,
  index: number,
  edit: Edit,
  seg: Segments | null | undefined,
  ball?: { x: number; y: number },
) {
  const { script, impact, at } = edit
  const inTime = glide((at - script.slow) / Math.max(0.001, script.twin - script.slow))
  const strength = inTime * (1 - glide((at - script.decide) / 0.16))
  if (strength <= 0) return
  const paths = impactMask(media, index, seg, edit)
  const { width, height, x, top } = frame
  const h = ctx.canvas.height
  if (paths?.length) {
    const path = new Path2D()
    let drawn = false
    for (const points of paths) {
      if (points.length < 3) continue
      drawn = true
      for (const [i, point] of points.entries()) {
        const u = x + (width * point[0]!) / media.width
        const v = top + (height * point[1]!) / media.height
        if (!i) path.moveTo(u, v)
        else path.lineTo(u, v)
      }
      path.closePath()
    }
    if (drawn) {
      // Clip only the background. Leave the original jersey, face and contact untouched.
      const exterior = new Path2D(path)
      exterior.rect(0, 0, ctx.canvas.width, h)
      ctx.save()
      ctx.clip(exterior, 'evenodd')
      ctx.globalAlpha *= strength
      ctx.fillStyle = 'rgba(5,9,22,.38)'
      ctx.fillRect(0, 0, ctx.canvas.width, h)
      ctx.lineJoin = 'round'
      ctx.save()
      const offset = h * (0.008 + 0.009 * glide((impact ?? (edit.struck ? 1 : 0)) / 0.45))
      ctx.translate(offset, offset * 0.55)
      ctx.fillStyle = '#0a0d20'
      ctx.fill(path, 'evenodd')
      ctx.restore()
      ctx.strokeStyle = '#fff1a1'
      ctx.lineWidth = h * 0.009
      ctx.stroke(path)
      ctx.restore()
    }
  }
  if (ball) impactFlash(ctx, x + width * ball.x, top + height * ball.y, h, impact)
}
