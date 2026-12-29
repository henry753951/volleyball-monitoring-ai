import type { Segments } from '~/composables/replay/useMotionMedia'
import { motionPerson, type MotionMedia } from '~/utils/replay/motionLayers'
import { highlightTime } from '~/utils/replay/highlightScript'
import { drawAura, drawHeroTag, type HeroMark } from './aura'
import { glide, type film } from './graphics'
import type { Edit } from './refine'

const LIGHT_UP_S = 0.22
const NOBODY: HeroMark = { color: '#f7cf47', ink: '#0b0d10', jersey: null, name: null }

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
  // Whoever wins the point is the key player from the first picture, also a blocker.
  const track =
    edit.block && edit.script.decide > edit.script.hit ? edit.block.trackId : edit.trackId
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
  hero: HeroMark = NOBODY,
) {
  const { script, impact, at } = edit
  const inTime = glide((at - script.start) / LIGHT_UP_S)
  const strength = inTime * (1 - glide((at - script.back) / LIGHT_UP_S))
  const { width, height, x, top } = frame
  const h = ctx.canvas.height
  if (strength > 0) {
    const shapes = (impactMask(media, index, seg, edit) ?? []).map(points =>
      points.map(
        point =>
          [
            x + (width * point[0]!) / media.width,
            top + (height * point[1]!) / media.height,
          ] as const,
      ),
    )
    const now = highlightTime(script, at, impact ?? (edit.struck ? 1 : 0))
    const struck = impact == null ? 0 : Math.sin(Math.min(1, impact) * Math.PI)
    drawAura(ctx, shapes, hero, now, strength, struck)
    drawHeroTag(ctx, shapes, hero, strength * (1 - glide((at - script.decide) / 0.2)))
  }
  if (ball) impactFlash(ctx, x + width * ball.x, top + height * ball.y, h, impact)
}
