import type { Segments } from '~/composables/replay/useMotionMedia'
import { motionPerson, type MotionMedia } from '~/utils/replay/motionLayers'
import { highlightTime } from '~/utils/replay/highlightScript'
import { drawAura, drawHeroTag, type HeroMark } from './aura'
import { impactFlash } from '~/utils/replay/ballLight'
import { glide, type film } from './graphics'
import type { Edit } from './refine'

const LIGHT_UP_S = 0.22
const NOBODY: HeroMark = { color: '#f7cf47', ink: '#0b0d10', jersey: null, name: null }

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
