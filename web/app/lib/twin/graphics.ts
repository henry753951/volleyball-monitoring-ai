import { DISSOLVE_S, highlightTime } from '~/utils/replay/highlightScript'
import type { Edit } from './refine'

export function spotlight(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const field = ctx.createLinearGradient(0, 0, 0, h)
  field.addColorStop(0, '#0b1e30')
  field.addColorStop(1, '#255161')
  ctx.fillStyle = field
  ctx.fillRect(0, 0, w, h)
}

/** Minimum jerk: position, velocity and acceleration all rest at both ends. */
export function glide(t: number) {
  const k = Math.max(0, Math.min(1, t))
  return k * k * k * (10 + k * (6 * k - 15))
}

const TURN_DELAY_S = 0.1
const MARK_S = 0.3
const REST_S = 0.4

/**
 * Where the camera is in its one move: closing in, turning along the net with the twin, back on
 * the film and out to the lines. It runs on the time of the show, see `highlightTime`.
 */
/**
 * The one clock of a highlight: everything that moves reads it. The film may cross the contact a
 * moment before the hold begins, and it stands a little behind it all through the hold.
 */
export function showClock({ script, at: film, impact, struck }: Edit) {
  const held = impact ?? (struck ? 1 : 0)
  const at =
    held <= 0
      ? Math.min(film, script.decide)
      : held < 1
        ? script.decide
        : Math.max(film, script.decide)
  return { at, now: highlightTime(script, at, held) }
}

export function shot(edit: Edit) {
  const { script } = edit
  const { at, now } = showClock(edit)
  const enter = highlightTime(script, script.twin, 0)
  const arrive = highlightTime(script, script.last, 1)
  const leave = highlightTime(script, script.back, 1)
  const finish = highlightTime(script, script.end, 1)
  const early = script.decide < script.last ? 1 : 0
  const contact = highlightTime(script, script.hit, early)
  const block = highlightTime(script, script.last, early)
  const between = (from: number, to: number) =>
    to > from ? glide((now - from) / (to - from)) : Number(now >= to)
  const back = between(leave, leave + DISSOLVE_S)
  return {
    lead: between(0, enter),
    approach: between(0, arrive),
    blend: between(enter, enter + DISSOLVE_S) * (1 - back),
    orbit: between(enter + TURN_DELAY_S, arrive) * (1 - between(arrive, leave)),
    /** The outline of whoever has the ball. */
    edge:
      between(enter + DISSOLVE_S, enter + DISSOLVE_S + MARK_S) *
      (1 - between(arrive, arrive + MARK_S)),
    follow: between(arrive, leave),
    /** From the hands of the attacker to those of the blocker. */
    transfer: edit.block ? between(contact, block) : 0,
    flight: Math.max(0, Math.min(1, (at - script.last) / Math.max(0.1, script.dead - script.last))),
    pullout: between(leave, Math.max(leave + MARK_S, finish - REST_S)),
  }
}

/** Where the whole picture of the film lies when this part of it fills the screen. */
export function filmFrame(
  v: HTMLVideoElement,
  w: number,
  h: number,
  u: number,
  y: number,
  zoom: number,
  anchorX = 0.5,
  anchorY = 0.5,
) {
  const scale = Math.max(w / v.videoWidth, h / v.videoHeight) * zoom
  const width = v.videoWidth * scale,
    height = v.videoHeight * scale
  const x = Math.min(0, Math.max(w - width, w * anchorX - u * width))
  const top = Math.min(0, Math.max(h - height, h * anchorY - y * height))
  return { x, top, width, height }
}

export function film(
  ctx: CanvasRenderingContext2D,
  v: HTMLVideoElement,
  w: number,
  h: number,
  u: number,
  y: number,
  zoom: number,
  anchorX = 0.5,
  anchorY = 0.5,
) {
  const frame = filmFrame(v, w, h, u, y, zoom, anchorX, anchorY)
  ctx.drawImage(v, frame.x, frame.top, frame.width, frame.height)
  return frame
}
