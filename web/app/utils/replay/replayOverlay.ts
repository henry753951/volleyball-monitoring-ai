import { ANALYSIS_PLAYER_FLAG, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import type { ReplayLayers } from '~/composables/replay/useReplayLayers'
import { hitColor } from './hitColors'
import {
  inPicture,
  motionFocus,
  motionPerson,
  type MotionFrame,
  type MotionOptions,
} from './motionLayers'
import { HALF_LENGTH, HALF_WIDTH } from '~/lib/court/courtCamera'
import type { CourtSide, ReplayPerson, ReplayTouch } from './replayTouches'
import {
  boxesAt,
  drawBox,
  drawFoundCourt,
  drawTrail,
  steadyBoxes,
  trailAt,
  type StageBox,
} from '../stage/stageOverlay'

/** The AI layers over the coach's replay: the drawing of the big screen, made for a small one. */
export interface ReplayOverlayScene {
  chunks: readonly AnalysisFrameChunk[]
  frame: number
  /** Frames in a second. */
  fps: number
  avoid?: readonly Area[]
  layers: ReplayLayers & {
    motion?: {
      frames: readonly MotionFrame[]
      focus?: number | null
      everyone: boolean
      boxes: boolean
      labels: boolean
    }
  }
  touches: readonly ReplayTouch[]
  sides: ReadonlyMap<number, CourtSide>
  named: ReadonlyMap<number, ReplayPerson>
  colors: Record<CourtSide, string>
  width: number
  height: number
}

/** Derive drawing options only. The saved switches must survive a change of view. */
export function replayVideoLayers(
  layers: ReplayLayers,
  motion: MotionOptions,
  frames: readonly MotionFrame[],
  focus?: number | null,
): ReplayOverlayScene['layers'] {
  if (!layers.on) return layers
  const picture = motion.view === 'window' ? { ...layers, map: false } : layers
  const labels = !!(motion.action || motion.lift || motion.body || motion.info)
  if (!frames.length || !(motion.motionBoxes || labels)) return picture
  return {
    ...picture,
    motion: {
      frames,
      focus,
      everyone: motion.everyone && focus == null,
      boxes: !!motion.motionBoxes,
      labels,
    },
  }
}

/** Match MotionLayer's selected player, including short gaps. A missing track keeps its usual plate. */
function motionTracks({ layers, frame, touches }: ReplayOverlayScene) {
  const motion = layers.motion
  const people = motion?.frames[frame]?.people
  if (!motion || !people?.length) return null
  const id = motionFocus(touches, frame, motion.focus)
  const primary = id != null && motionPerson(motion.frames, frame, id) ? new Set([id]) : null
  // Only the focused player has a detail panel.
  const players = motion.everyone
    ? new Set(people.filter(inPicture).map(person => person.id))
    : primary
  if (primary && id != null) players?.add(id)
  return {
    boxes: motion.boxes ? players : null,
    labels: motion.labels ? primary : null,
  }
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
/** For the moments in which the lines of the court are not found, as after a cut or a zoom. */
function remembered({ frame, layers, sides }: ReplayOverlayScene): CourtPlayer[] {
  const players: CourtPlayer[] = []
  for (const person of layers.motion?.frames[frame]?.people ?? []) {
    const side = person.id == null ? undefined : sides.get(person.id)
    if (!side || !person.ground || !inPicture(person)) continue
    const [x, y] = person.ground
    players.push({
      trackId: person.id!,
      side,
      x: x! / (2 * HALF_LENGTH),
      y: y! / (2 * HALF_WIDTH),
    })
  }
  return players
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
  if (y < 0 || x < 0 || x + width > (context.canvas?.width ?? Infinity)) return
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
  for (let tries = 0; tries <= taken.length; tries += 1) {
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

/** A quick reception must not erase the preceding serve's speed. Never show it before contact. */
function speedNow(scene: ReplayOverlayScene) {
  return scene.touches.findLast(
    touch =>
      touch.kmh != null &&
      Number.isFinite(touch.kmh) &&
      touch.kmh > 0 &&
      touch.frame <= scene.frame &&
      (touch.flightStart == null || scene.frame / scene.fps >= touch.flightStart) &&
      scene.frame - touch.frame <= 1.5 * scene.fps,
  )
}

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
  const found = courtPlayersAt(chunk, scene.frame, scene.sides)
  for (const player of found.length ? found : remembered(scene)) {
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
  let previous: AnalysisFrameChunk | null = null
  let previousRect = { width: 0, height: 0 }

  return function draw(context: CanvasRenderingContext2D, scene: ReplayOverlayScene) {
    const { frame, layers, width, height } = scene
    if (!layers.on || frame < 0) return
    const unit = unitOf(width)
    const rect = { x: 0, y: 0, width: width / unit, height: height / unit }
    const chunk = chunkAt(scene.chunks, frame)
    const now = touchNow(scene.touches, frame, scene.fps)
    const covered = motionTracks(scene)
    const motionBoxes = covered?.boxes
    const motionLabels = covered?.labels
    const resized = previousRect.width !== rect.width || previousRect.height !== rect.height
    if (frame !== lastFrame || previous !== chunk || resized) {
      const measured = chunk ? boxesAt(chunk, frame, rect) : []
      const reset =
        resized || chunk?.analysisId !== previous?.analysisId || Math.abs(frame - lastFrame) > 6
      boxes = steadyBoxes(reset ? new Map() : boxes, measured)
      lastFrame = frame
      previous = chunk
      previousRect = rect
    }
    context.save()
    context.scale(unit, unit)
    if (layers.lines) drawFoundCourt(context, scene.chunks, frame, rect, scene.colors, true)
    // Farther players first, so nearer ones lie over them.
    const order = [...boxes.values()]
      .filter(box => scene.sides.has(box.trackId))
      .sort((a, b) => a.y + a.height - b.y - b.height)
    if (layers.boxes)
      for (const box of order) {
        if (!motionBoxes?.has(box.trackId))
          drawBox(context, box, scene.colors[scene.sides.get(box.trackId)!])
      }
    if (layers.ball) {
      const flown = scene.touches.map(touch => ({ at: touch.frame, hit: touch.group }))
      drawTrail(context, trailAt(scene.chunks, frame, rect), frame, flown, { fps: scene.fps })
    }
    context.restore()

    if (layers.actions && now) drawRing(context, scene, now)

    const size = clamp(Math.round(width / 70), 13, 17)
    const taken: Area[] = (scene.avoid ?? []).map(r => ({
      x: r.x - 4,
      y: r.y - 4,
      width: r.width + 8,
      height: r.height + 8,
    }))
    if (layers.map) {
      const mapWidth = clamp(width * 0.2, 130, 220)
      taken.push({
        x: width - mapWidth * 1.22 - 16,
        y: 0,
        width: mapWidth * 1.22 + 16,
        height: mapWidth * 0.72 + 16,
      })
    }
    const speed = layers.speed && speedNow(scene)
    if (speed) {
      drawPlate(
        context,
        {
          action: {
            text: `${speed.flightStart == null ? '約' : '飛行中'} ${speed.kmh} km/h`,
            color: '#ffffff',
          },
          edge: hitColor(speed.group),
        },
        (w, h) => {
          const place = freeSpot(
            { x: 12, y: Math.max(6, height - h - 44), width: w, height: h },
            taken,
          )
          taken.push(place)
          return place
        },
        size,
      )
    }
    const action = layers.actions && now ? { text: now.label, color: hitColor(now.group) } : null
    for (const box of order.toReversed()) {
      if (motionLabels?.has(box.trackId)) continue
      const played = now?.trackId === box.trackId ? now : null
      const person =
        layers.names && (played || layers.allNames)
          ? (played?.person ?? scene.named.get(box.trackId))
          : null
      if (!person && !(played && action)) continue
      drawPlate(
        context,
        {
          number: person?.jersey,
          name: person?.name,
          action: played ? action : null,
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
    // A touch may have a name or an event even when the player's box is missing.
    const tagged =
      now &&
      now.trackId != null &&
      (motionLabels?.has(now.trackId) || order.some(box => box.trackId === now.trackId))
    const person =
      layers.names && now
        ? (now.person ?? (now.trackId == null ? null : scene.named.get(now.trackId)))
        : null
    if (now && !tagged && (person || action)) {
      const spot = now.ball ? null : trailAt(scene.chunks, frame, rect).at(-1)?.at(-1)
      const ball = now.ball
        ? { x: now.ball.x * width, y: now.ball.y * height }
        : spot && Math.abs(frame - spot.frame) <= 1
          ? { x: spot.x * unit, y: spot.y * unit }
          : null
      if (ball)
        drawPlate(
          context,
          {
            number: person?.jersey,
            name: person?.name,
            action,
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
