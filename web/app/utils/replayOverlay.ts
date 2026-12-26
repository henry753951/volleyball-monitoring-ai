import { ANALYSIS_PLAYER_FLAG, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { ReplayLayers } from '~/composables/useReplayLayers'
import { hitColor } from './hitColors'
import type { CourtSide, ReplayPerson, ReplayTouch } from './replayTouches'
import { boxesAt, drawBox, drawTrail, steadyBoxes, trailAt, type StageBox } from './stageOverlay'

/** The AI layers over the coach's replay: the drawing of the big screen, made for a small one. */
export interface ReplayOverlayScene {
  chunks: readonly AnalysisFrameChunk[]
  frame: number
  /** Frames in a second. */
  fps: number
  layers: ReplayLayers
  touches: readonly ReplayTouch[]
  sides: ReadonlyMap<number, CourtSide>
  named: ReadonlyMap<number, ReplayPerson>
  colors: Record<CourtSide, string>
  width: number
  height: number
}

/** A name stays with its touch: the tracking may give the same track to another player later. */
export const TOUCH_BEFORE_S = 0.35
export const TOUCH_AFTER_S = 1.1
const RING_S = 0.45

/** The touch that is being played now, the nearest one when two are close. */
export function touchNow(
  touches: readonly ReplayTouch[],
  frame: number,
  fps: number,
): ReplayTouch | null {
  let best: ReplayTouch | null = null
  for (const touch of touches) {
    const seconds = (frame - touch.frame) / fps
    if (seconds < -TOUCH_BEFORE_S || seconds > TOUCH_AFTER_S) continue
    if (!best || Math.abs(frame - touch.frame) < Math.abs(frame - best.frame)) best = touch
  }
  return best
}

export function chunkAt(chunks: readonly AnalysisFrameChunk[], frame: number) {
  return (
    chunks.find(chunk => {
      const local = frame - Number(chunk.startFrameIndex)
      return local >= 0 && local < chunk.frameCount
    }) ?? null
  )
}

export interface CourtPlayer {
  trackId: number
  side: CourtSide
  /** Canonical, and not clamped: players run out of the court. */
  x: number
  y: number
}
export function courtPlayersAt(
  chunk: AnalysisFrameChunk | null,
  frame: number,
  sides: ReadonlyMap<number, CourtSide>,
): CourtPlayer[] {
  const local = chunk ? frame - Number(chunk.startFrameIndex) : -1
  if (!chunk || local < 0 || local >= chunk.frameCount) return []
  const players: CourtPlayer[] = []
  for (let index = chunk.frameOffsets[local]!; index < chunk.frameOffsets[local + 1]!; index += 1) {
    if (!((chunk.playerFlags[index] ?? 0) & ANALYSIS_PLAYER_FLAG.courtPosition)) continue
    const at = chunk.courtPositions[index]
    const side = sides.get(chunk.trackIds[index]!)
    if (!at || !side || !Number.isFinite(at.x) || !Number.isFinite(at.y)) continue
    players.push({ trackId: chunk.trackIds[index]!, side, x: at.x, y: at.y })
  }
  return players
}

const FAMILY = "'Archivo Variable', ui-sans-serif, system-ui, 'PingFang TC', sans-serif"
/** Measuring a text on every frame is slow, and there are only a few dozen of them. */
const widths = new Map<string, number>()
export function textWidth(context: CanvasRenderingContext2D, font: string, text: string) {
  const key = font + text
  let width = widths.get(key)
  if (width === undefined) {
    context.font = font
    width = context.measureText(text).width
    if (document.fonts?.check(font, text)) widths.set(key, width)
  }
  return width
}

export interface Plate {
  number?: string | null
  name?: string | null
  /** What the player does, in the colour of the hit. */
  action?: { text: string; color: string } | null
  edge: string
}
/** Flat graphite with a thin edge in the kit colour, like the score. Returns the size it takes. */
export function drawPlate(
  context: CanvasRenderingContext2D,
  plate: Plate,
  place: (width: number, height: number) => { x: number; y: number },
  size = 13,
) {
  const height = Math.round(size * 1.7)
  const pad = Math.round(size * 0.5)
  const parts = [
    { text: plate.number, font: `700 ${size + 1}px ${FAMILY}`, color: '#ffffff' },
    { text: plate.name, font: `500 ${size}px ${FAMILY}`, color: '#dfe4ea' },
    { text: plate.action?.text, font: `700 ${size}px ${FAMILY}`, color: plate.action?.color ?? '' },
  ].flatMap(part =>
    part.text
      ? [{ ...part, text: part.text, width: textWidth(context, part.font, part.text) }]
      : [],
  )
  if (!parts.length) return
  const width = 3 + parts.reduce((sum, part) => sum + part.width + pad, pad)
  const { x, y } = place(width, height)
  context.fillStyle = '#14171ce6'
  context.fillRect(x, y, width, height)
  context.fillStyle = plate.edge
  context.fillRect(x, y, 3, height)
  context.textBaseline = 'middle'
  let left = x + 3 + pad
  for (const part of parts) {
    context.font = part.font
    context.fillStyle = part.color
    context.fillText(part.text, left, y + height / 2 + 1)
    left += part.width + pad
  }
}

interface Area {
  x: number
  y: number
  width: number
  height: number
}
/** Moves a plate up until it no longer lies on another one. */
export function freeSpot(wanted: Area, taken: readonly Area[]): Area {
  const place = { ...wanted }
  for (let tries = 0; tries < 4; tries += 1) {
    const hit = taken.find(
      other =>
        place.x < other.x + other.width &&
        other.x < place.x + place.width &&
        place.y < other.y + other.height &&
        other.y < place.y + place.height,
    )
    if (!hit) return place
    place.y = hit.y - place.height - 3
  }
  return place
}

/** Draws the measures of the big screen at the size of this picture. */
const unitOf = (width: number) => Math.max(0.5, Math.min(1, width / 1500))
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

const withSpeed = (touch: ReplayTouch) =>
  touch.kmh ? `${touch.label} 約 ${touch.kmh} km/h` : touch.label

function drawRing(context: CanvasRenderingContext2D, scene: ReplayOverlayScene, now: ReplayTouch) {
  const since = (scene.frame - now.frame) / scene.fps
  if (!now.ball || since < 0 || since > RING_S) return
  const grown = 1 - (1 - since / RING_S) ** 3
  context.globalAlpha = 1 - since / RING_S
  context.strokeStyle = hitColor(now.group)
  context.lineWidth = 3
  context.beginPath()
  context.arc(now.ball.x * scene.width, now.ball.y * scene.height, 10 + grown * 22, 0, Math.PI * 2)
  context.stroke()
  context.globalAlpha = 1
}

function drawMap(
  context: CanvasRenderingContext2D,
  scene: ReplayOverlayScene,
  chunk: AnalysisFrameChunk | null,
) {
  const width = clamp(scene.width * 0.2, 130, 220)
  const height = width / 2
  // Room around the lines, so a player outside the court is shown outside the court.
  const edge = Math.round(width * 0.11)
  const x = scene.width - width - edge * 2 - 12
  const court = { x: x + edge, y: 12 + edge }
  context.fillStyle = '#0f1215e6'
  context.fillRect(x, 12, width + edge * 2, height + edge * 2)
  context.fillStyle = '#1e2329'
  context.fillRect(court.x, court.y, width, height)
  context.strokeStyle = '#ffffffa8'
  context.lineWidth = 1
  context.strokeRect(court.x, court.y, width, height)
  context.beginPath()
  for (const share of [1 / 3, 1 / 2, 2 / 3]) {
    context.moveTo(court.x + width * share, court.y)
    context.lineTo(court.x + width * share, court.y + height)
  }
  context.stroke()
  context.save()
  context.beginPath()
  context.rect(x, 12, width + edge * 2, height + edge * 2)
  context.clip()
  for (const player of courtPlayersAt(chunk, scene.frame, scene.sides)) {
    context.fillStyle = scene.colors[player.side]
    context.beginPath()
    context.arc(court.x + player.x * width, court.y + player.y * height, 3.5, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

/** Keeps the boxes of the last frame, because they follow the players with a short delay. */
export function createReplayOverlay() {
  let boxes = new Map<number, StageBox>()
  let lastFrame = -1

  return function draw(context: CanvasRenderingContext2D, scene: ReplayOverlayScene) {
    const { frame, layers, width, height } = scene
    if (!layers.on || frame < 0) return
    const unit = unitOf(width)
    const rect = { x: 0, y: 0, width: width / unit, height: height / unit }
    const chunk = chunkAt(scene.chunks, frame)
    const now = touchNow(scene.touches, frame, scene.fps)

    if (chunk && frame !== lastFrame) {
      const measured = boxesAt(chunk, frame, rect).filter(box => scene.sides.has(box.trackId))
      boxes = steadyBoxes(Math.abs(frame - lastFrame) > 6 ? new Map() : boxes, measured)
      lastFrame = frame
    } else if (!chunk) boxes = new Map()

    context.save()
    context.scale(unit, unit)
    // Farther players first, so nearer ones lie over them.
    const order = [...boxes.values()].toSorted((a, b) => a.y + a.height - b.y - b.height)
    for (const box of order)
      if (layers.boxes || now?.trackId === box.trackId)
        drawBox(context, box, scene.colors[scene.sides.get(box.trackId)!])
    if (layers.ball) drawTrail(context, trailAt(scene.chunks, frame, rect), frame)
    context.restore()

    if (layers.actions && now) drawRing(context, scene, now)

    const size = clamp(Math.round(width / 70), 13, 17)
    const taken: Area[] = []
    for (const box of order.toReversed()) {
      const played = now?.trackId === box.trackId ? now : null
      // Only who plays the ball; everybody at once comes with the boxes.
      if (!played && !layers.boxes) continue
      const person = scene.named.get(box.trackId) ?? played?.person ?? null
      const action =
        played && layers.actions && !played.landing
          ? { text: withSpeed(played), color: hitColor(played.group) }
          : null
      if (!(layers.names && person) && !action) continue
      drawPlate(
        context,
        {
          number: layers.names ? person?.jersey : null,
          name: layers.names ? person?.name : null,
          action,
          edge: scene.colors[scene.sides.get(box.trackId)!],
        },
        (plateWidth, plateHeight) => {
          const wanted = {
            x: clamp(
              (box.x + box.width / 2) * unit - plateWidth / 2,
              6,
              Math.max(6, width - plateWidth - 6),
            ),
            y: Math.max(6, box.y * unit - plateHeight - 7),
            width: plateWidth,
            height: plateHeight,
          }
          const place = freeSpot(wanted, taken)
          taken.push(place)
          return place
        },
        size,
      )
    }
    // Nobody was recognized as the hitter: the word then stands beside the ball itself.
    const tagged = now && order.some(box => box.trackId === now.trackId)
    if (layers.actions && now && !now.landing && !tagged) {
      const spot = trailAt(scene.chunks, frame, rect).at(-1)?.at(-1)
      const ball = now.ball
        ? { x: now.ball.x * width, y: now.ball.y * height }
        : spot && { x: spot.x * unit, y: spot.y * unit }
      if (ball)
        drawPlate(
          context,
          {
            action: { text: withSpeed(now), color: hitColor(now.group) },
            edge: now.side ? scene.colors[now.side] : '#98a2ae',
          },
          (plateWidth, plateHeight) =>
            freeSpot(
              {
                x: clamp(ball.x + 16, 6, Math.max(6, width - plateWidth - 6)),
                y: Math.max(6, ball.y - plateHeight - 14),
                width: plateWidth,
                height: plateHeight,
              },
              taken,
            ),
          size,
        )
    }
    if (layers.map) drawMap(context, scene, chunk)
  }
}
