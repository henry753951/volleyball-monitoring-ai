import type { Edit } from './refine'

export function spotlight(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const field = ctx.createLinearGradient(0, 0, 0, h)
  field.addColorStop(0, '#0b1e30')
  field.addColorStop(1, '#255161')
  ctx.fillStyle = field
  ctx.fillRect(0, 0, w, h)
}

/** Integrate a smoothstep velocity ramp at either end of a steady glide.
 * Both velocity and acceleration meet the held frames at zero. */
function glide(t: number) {
  if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1
  const ramp = 0.32
  const d = Math.min(t, 1 - t)
  const u = d / ramp
  const travel = d < ramp ? d * u * u * (1 - u / 2) : d - ramp / 2
  const part = travel / (1 - ramp)
  return t < 0.5 ? part : 1 - part
}

/** The freeze seeks a quarter of a sample inside the contact. A two-frame
 * transfer would otherwise skip the first eighth of the movement on release.
 * Land back on the unmodified clock with unit slope at the next sample. */
export function releaseFrame(at: number, edit?: Edit | null) {
  if (!edit?.block || edit.impact != null || edit.progress < 0.5) return at
  const t = at - edit.hitFrame
  if (t < 0 || t >= 1) return at
  const u = Math.max(0, (t - 0.25) / 0.75)
  return edit.hitFrame + u * u * (2.25 - 1.25 * u)
}

/** Fade between film and the twin only on the matched camera. Never let a
 * rounded video frame start the return while still approaching contact. */
export function shot(edit: Edit, index: number) {
  const { progress, hitFrame, flightEndFrame: end, impact } = edit
  const release = impact == null && progress >= 0.5
  const approach = impact == null ? glide(progress * 2) : 1
  const held = impact ?? (release ? 1 : 0)
  const tail = release ? (progress - 0.5) * 2 : 0
  const travel =
    end != null && end > hitFrame
      ? ((edit.frameTime ?? index) - hitFrame) / (end - hitFrame)
      : tail * 1.45
  // A reel can cut off the flight. Get back to the uncropped film by its out point.
  const flight = release
    ? Math.min(1, Math.max(tail, edit.flightPortion ? tail / edit.flightPortion : travel))
    : 0
  // The first release is a hand-off across the net. Wait until the
  // deflection to return to the film, without another pause or a second zoom.
  const block = edit.block
  const frame = edit.frameTime ?? index
  const transfer =
    block && release ? glide((frame - hitFrame) / Math.max(1, block.frame - hitFrame)) : 0
  const after = block && release ? Math.max(0, frame - block.frame) : 0
  const remaining = block && end != null ? end - block.frame : 36
  // For a very short rebound, let the orbit finish during the landing hold.
  // A cut-down reel still releases the entire picture by its own out point.
  const out = Math.max(0, (tail - 0.68) / 0.32)
  const rebound = block ? Math.min(1, Math.max(out, after / Math.max(1, remaining))) : flight
  const camera = block ? Math.min(1, Math.max(out, after / Math.max(15, remaining))) : flight
  const back = glide((camera - 0.74) / 0.26)
  const blend = glide(held / 0.28) * (1 - back)
  const orbit = glide((held - 0.28) / 0.72) * (1 - glide(camera / 0.74))
  const edge = glide((held - 0.19) / 0.18) * (1 - glide((held - 0.74) / 0.25))
  const follow = glide(camera / 0.74)
  // Give the eye a beat at the destination. A truncated shot still needs
  // room to settle, even if a second contact happens at the very end.
  const settle = edit.flightPortion != null ? Math.min(0.82, edit.flightPortion + 0.055) : 0.52
  const pullout = glide((tail - settle) / (1 - settle))
  return { approach, blend, orbit, edge, follow, flight: rebound, transfer, back, pullout }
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
