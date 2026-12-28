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
  ctx.rotate(t * 0.55)
  ctx.strokeStyle = '#fffbe2'
  ctx.lineWidth = 5 * (1 - t)
  for (const start of [0, Math.PI]) {
    ctx.beginPath()
    ctx.arc(0, 0, 26 + open * 23, start, start + 1.75)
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
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity
    for (const points of paths) {
      if (points.length < 3) continue
      for (const [i, point] of points.entries()) {
        const u = x + (width * point[0]!) / media.width
        const v = top + (height * point[1]!) / media.height
        minX = Math.min(minX, u)
        maxX = Math.max(maxX, u)
        minY = Math.min(minY, v)
        maxY = Math.max(maxY, v)
        if (!i) path.moveTo(u, v)
        else path.lineTo(u, v)
      }
      path.closePath()
    }
    if (maxY > minY && maxX > minX) {
      // Clip only the background. Leave the original jersey, face and contact untouched.
      const exterior = new Path2D(path)
      exterior.rect(0, 0, ctx.canvas.width, h)
      ctx.save()
      ctx.clip(exterior, 'evenodd')
      ctx.globalAlpha *= strength
      const cx = (minX + maxX) / 2
      const cy = minY + (maxY - minY) * 0.46
      const radius = Math.max(h * 0.24, (maxY - minY) * 0.8, (maxX - minX) * 0.9)
      const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.85)
      light.addColorStop(0, 'rgba(255,239,195,.16)')
      light.addColorStop(0.24, 'rgba(255,239,195,.07)')
      light.addColorStop(0.55, 'rgba(7,12,25,.28)')
      light.addColorStop(1, 'rgba(4,8,18,.58)')
      ctx.fillStyle = light
      ctx.fillRect(0, 0, ctx.canvas.width, h)
      ctx.lineJoin = 'round'
      ctx.save()
      const offset = h * (0.004 + 0.005 * glide((impact ?? (edit.struck ? 1 : 0)) / 0.45))
      ctx.translate(offset, offset * 0.55)
      ctx.fillStyle = 'rgba(8,12,25,.7)'
      ctx.fill(path, 'evenodd')
      ctx.restore()
      ctx.strokeStyle = '#fff1a1'
      ctx.lineWidth = h * 0.005
      ctx.stroke(path)
      ctx.restore()
    }
  }
  if (ball) impactFlash(ctx, x + width * ball.x, top + height * ball.y, h, impact)
}
