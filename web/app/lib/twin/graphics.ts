import { ease, type Edit } from './refine'

export function spotlight(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const field = ctx.createLinearGradient(0, 0, 0, h)
  field.addColorStop(0, '#0b1e30')
  field.addColorStop(1, '#255161')
  ctx.fillStyle = field
  ctx.fillRect(0, 0, w, h)
}

/** Progress before contact uses film time. The turn only starts after the
 * actor has faded in on the source camera, while the video frame is held. */
export function shot(edit: Edit, index: number) {
  const { progress, hitFrame, flightEndFrame: end, impact } = edit
  const after = index >= hitFrame || progress > 0.5
  const approach = after || impact != null ? 1 : ease(progress * 2)
  const held = impact ?? (after ? 1 : 0)
  const release = after && impact == null
  const flight = release
    ? end != null && end > hitFrame
      ? Math.min(1, (index - hitFrame) / (end - hitFrame))
      : ease((progress - 0.5) * 2.9)
    : 0
  const back = ease((flight - 0.56) / 0.4)
  const blend = ease((approach - 0.88 + held * 0.72) / 0.32) * (1 - back)
  const orbit = ease((held - 0.29) / 0.71) * (1 - ease(flight / 0.74))
  const edge = ease((held - 0.19) / 0.18) * (1 - ease((held - 0.74) / 0.25))
  const follow = ease(flight * 1.75)
  const pullout = release ? ease((progress - 0.5) * 2) : 0
  return { approach, blend, orbit, edge, follow, flight, back, pullout }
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
  const scale = Math.max(w / v.videoWidth, h / v.videoHeight) * zoom
  const width = v.videoWidth * scale,
    height = v.videoHeight * scale
  const x = Math.min(0, Math.max(w - width, w * anchorX - u * width))
  const top = Math.min(0, Math.max(h - height, h * anchorY - y * height))
  ctx.drawImage(v, x, top, width, height)
  return { x, top, width, height }
}
