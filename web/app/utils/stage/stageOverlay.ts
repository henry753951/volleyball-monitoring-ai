import { drawLight, drawThread, type FlightHit } from '../replay/ballLight'
import { stableCourt } from '~/lib/twin/stableCourt'
import { COURT_LINE_PATHS } from '../media/videoContentRect'
import {
  ANALYSIS_BALL_FLAG,
  ANALYSIS_PLAYER_FLAG,
  type AnalysisFrameChunk,
} from '@volleyball-monitoring/contracts'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { inkOn } from '~/lib/match/shirtColors'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stage/stageMotion'

/** The AI layers of the big screen: large, in the colours of the kits, without any figures. */
export interface OverlayPlayer {
  side: 'home' | 'away'
  jersey: string | null
  name: string | null
  id: string | null
}
export interface StageBox {
  trackId: number
  x: number
  y: number
  width: number
  height: number
}
export interface StageSpot {
  frame: number
  x: number
  y: number
}

const MOST = 65_535
const TRAIL_FRAMES = 40
/** Farther than this in one frame is another ball, or a wrong one. A broadcast that leaves pictures
 * out at a hard hit shows the ball as far away as that in the next one. */
const LONGEST_STEP = 0.16 * Math.hypot(STAGE_WIDTH, STAGE_HEIGHT)

/** Where a video lies that fills the stage and is cut at its edges, like `object-fit: cover`. */
export function coverRect(videoWidth: number, videoHeight: number) {
  if (videoWidth <= 0 || videoHeight <= 0)
    return { x: 0, y: 0, width: STAGE_WIDTH, height: STAGE_HEIGHT }
  const scale = Math.max(STAGE_WIDTH / videoWidth, STAGE_HEIGHT / videoHeight)
  const [width, height] = [videoWidth * scale, videoHeight * scale]
  return { x: (STAGE_WIDTH - width) / 2, y: (STAGE_HEIGHT - height) / 2, width, height }
}
type Rect = ReturnType<typeof coverRect>

/** Smooth in source space before projecting. Otherwise a pan adds a second delay to the boxes. */
export function projectBoxes(source: ReadonlyMap<number, StageBox>, rect: Rect) {
  const result = new Map<number, StageBox>()
  for (const [trackId, box] of source) {
    const x = rect.x + box.x * rect.width
    const y = rect.y + box.y * rect.height
    const width = box.width * rect.width
    const height = box.height * rect.height
    if (x + width < 0 || x > STAGE_WIDTH || y + height < 0 || y > STAGE_HEIGHT) continue
    result.set(trackId, { trackId, x, y, width, height })
  }
  return result
}

/** The first points of the found court are the ends of its lines; the others lie between them. */
const COURT_ANCHORS = 10

function localFrame(chunk: AnalysisFrameChunk, frame: number) {
  const local = frame - Number(chunk.startFrameIndex)
  return local >= 0 && local < chunk.frameCount ? local : null
}

/** Who a track is. Only the two teams get a box: referees and ball kids stay without one. */
export function overlayPlayers(
  replay: CoachRallyReplay | null,
  homeTeamId: string,
  teamOfPlayer: ReadonlyMap<string, string>,
): Map<number, OverlayPlayer> {
  const players = new Map<number, OverlayPlayer>()
  // Somebody may have named only the player of a touch, not the whole track.
  const named = new Map(
    (replay?.analysis?.contact_events ?? []).flatMap(event => {
      const actor = event.ball_event?.actor
      return actor && actor.track_id !== null ? [[actor.track_id, actor] as const] : []
    }),
  )
  for (const track of replay?.analysis?.tracks ?? []) {
    const identity = track.identity ?? named.get(track.track_id) ?? null
    const teamId =
      (identity && teamOfPlayer.get(identity.roster_entry_id)) ??
      (track.court_side === 'left'
        ? replay?.rally.left_team.id
        : track.court_side === 'right'
          ? replay?.rally.right_team.id
          : null)
    if (!teamId) continue
    players.set(track.track_id, {
      side: teamId === homeTeamId ? 'home' : 'away',
      jersey: identity?.jersey_number ?? null,
      name: identity?.name ?? null,
      id: identity?.roster_entry_id ?? null,
    })
  }
  return players
}

/** Players run out of the court, but nobody in the stands plays. In shares of the court. */
const AROUND = { x: 0.45, y: 0.9 }
function nearCourt(chunk: AnalysisFrameChunk, index: number) {
  if (!((chunk.playerFlags[index] ?? 0) & ANALYSIS_PLAYER_FLAG.courtPosition)) return true
  const at = chunk.courtPositions[index]
  return !at || (Math.abs(at.x - 0.5) <= 0.5 + AROUND.x && Math.abs(at.y - 0.5) <= 0.5 + AROUND.y)
}

export function boxesAt(chunk: AnalysisFrameChunk, frame: number, rect: Rect): StageBox[] {
  const local = localFrame(chunk, frame)
  if (local === null) return []
  const boxes: StageBox[] = []
  for (let index = chunk.frameOffsets[local]!; index < chunk.frameOffsets[local + 1]!; index += 1) {
    const box = chunk.frameBboxes[index]
    if (!box || !((chunk.playerFlags[index] ?? 0) & ANALYSIS_PLAYER_FLAG.frameBBox)) continue
    if (!nearCourt(chunk, index)) continue
    boxes.push({
      trackId: chunk.trackIds[index]!,
      x: rect.x + (box.x1 / MOST) * rect.width,
      y: rect.y + (box.y1 / MOST) * rect.height,
      width: ((box.x2 - box.x1) / MOST) * rect.width,
      height: ((box.y2 - box.y1) / MOST) * rect.height,
    })
  }
  return boxes
}

/** The measured edges tremble a little; every box follows them with a short delay. */
export function steadyBoxes(
  before: ReadonlyMap<number, StageBox>,
  now: readonly StageBox[],
  follow = 0.45,
): Map<number, StageBox> {
  return new Map(
    now.map(box => {
      const last = before.get(box.trackId)
      if (!last || Math.hypot(last.x - box.x, last.y - box.y) > box.width) return [box.trackId, box]
      const mix = (key: 'x' | 'y' | 'width' | 'height') =>
        last[key] + (box[key] - last[key]) * follow
      return [
        box.trackId,
        {
          trackId: box.trackId,
          x: mix('x'),
          y: mix('y'),
          width: mix('width'),
          height: mix('height'),
        },
      ]
    }),
  )
}

/** The way of the ball up to this frame, in stretches without a gap. */
export function trailAt(
  chunks: readonly AnalysisFrameChunk[],
  frame: number,
  rect: Rect,
): StageSpot[][] {
  const stretches: StageSpot[][] = []
  const limit = LONGEST_STEP * Math.max(1, rect.width / STAGE_WIDTH, rect.height / STAGE_HEIGHT)
  for (let at = Math.max(0, frame - TRAIL_FRAMES); at <= frame; at += 1) {
    const chunk = chunks.find(item => localFrame(item, at) !== null)
    if (!chunk) continue
    const local = localFrame(chunk, at)!
    const position = chunk.ballFramePositions[local]
    if (!position || !((chunk.ballFlags[local] ?? 0) & ANALYSIS_BALL_FLAG.framePosition)) continue
    const spot = {
      frame: at,
      x: rect.x + (position.x / MOST) * rect.width,
      y: rect.y + (position.y / MOST) * rect.height,
    }
    const last = stretches.at(-1)?.at(-1)
    const gap = last ? at - last.frame : 0
    if (last && gap <= 2 && Math.hypot(spot.x - last.x, spot.y - last.y) <= limit * gap)
      stretches.at(-1)!.push(spot)
    else stretches.push([spot])
  }
  return stretches
}

/** Between two pictures the ball flew a curve. */
const STEPS = 4
function curve(seen: readonly StageSpot[]) {
  // A ball is found a little beside its place from picture to picture. Its ends, a hit or the ball
  // itself, stay where they are.
  const spots = seen.map((spot, index) => {
    const [before, after] = [seen[index - 1], seen[index + 1]]
    if (!before || !after) return spot
    const calm = (axis: 'x' | 'y') => (before[axis] + 2 * spot[axis] + after[axis]) / 4
    return { frame: spot.frame, x: calm('x'), y: calm('y') }
  })
  const way: StageSpot[] = spots.length ? [spots[0]!] : []
  for (let index = 1; index < spots.length; index += 1) {
    const [from, to] = [spots[index - 1]!, spots[index]!]
    const [before, after] = [spots[index - 2] ?? from, spots[index + 1] ?? to]
    for (let step = 1; step <= STEPS; step += 1) {
      const t = step / STEPS
      const at = (axis: 'x' | 'y') =>
        0.5 *
        (2 * from[axis] +
          (to[axis] - before[axis]) * t +
          (2 * before[axis] - 5 * from[axis] + 4 * to[axis] - after[axis]) * t * t +
          (3 * from[axis] - before[axis] - 3 * to[axis] + after[axis]) * t * t * t)
      way.push({ frame: from.frame + (to.frame - from.frame) * t, x: at('x'), y: at('y') })
    }
  }
  return way
}

/** Taken apart at the hits: there the way has a corner, and the light of another hit begins. */
function piecesOf(stretch: readonly StageSpot[], hits: readonly FlightHit[]) {
  const pieces: { hit: FlightHit | undefined; spots: StageSpot[] }[] = []
  for (const spot of stretch) {
    const hit = hits.findLast(item => item.at <= spot.frame)
    const last = pieces.at(-1)
    if (last && last.hit === hit) last.spots.push(spot)
    else {
      last?.spots.push(spot)
      pieces.push({ hit, spots: [spot] })
    }
  }
  return pieces
}

/** The way of the ball in the film. `hits` are given by frame; `heat` is 1 where a speed was just measured. */
export function drawTrail(
  context: CanvasRenderingContext2D,
  stretches: readonly StageSpot[][],
  frame: number,
  hits: readonly FlightHit[] = [],
  { fps = 60, heat = 0 }: { fps?: number; heat?: number } = {},
) {
  const flights = stretches
    .flatMap(stretch => piecesOf(stretch, hits))
    .map(({ hit, spots }) => ({
      hit,
      spots: curve(spots).map(({ x, y, frame: at }) => ({ x, y, ago: (frame - at) / fps })),
    }))
  for (const { hit, spots } of flights)
    drawThread(context, spots, hit?.hit, { size: 3.5, seconds: TRAIL_FRAMES / fps })
  for (const { hit, spots } of flights) drawLight(context, spots, hit?.hit, { size: 15, heat })
  const ball = stretches.at(-1)?.at(-1)
  if (!ball || frame - ball.frame > 1) return
  context.lineWidth = 6
  context.strokeStyle = '#0b0d1080'
  context.beginPath()
  context.arc(ball.x, ball.y, 16, 0, 7)
  context.stroke()
  context.lineWidth = 2.5
  context.strokeStyle = '#ffffff'
  context.stroke()
}

export function drawBox(context: CanvasRenderingContext2D, box: StageBox, color: string) {
  const corner = Math.min(26, box.width * 0.28, box.height * 0.2)
  const [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height]
  const trace = () => {
    context.beginPath()
    context.moveTo(left, top + corner)
    context.lineTo(left, top)
    context.lineTo(left + corner, top)
    context.moveTo(right - corner, top)
    context.lineTo(right, top)
    context.lineTo(right, top + corner)
    context.moveTo(right, bottom - corner)
    context.lineTo(right, bottom)
    context.lineTo(right - corner, bottom)
    context.moveTo(left + corner, bottom)
    context.lineTo(left, bottom)
    context.lineTo(left, bottom - corner)
    context.stroke()
  }
  context.lineCap = 'butt'
  context.lineJoin = 'miter'
  context.strokeStyle = '#0b0d1080'
  context.lineWidth = 7
  trace()
  context.strokeStyle = color
  context.lineWidth = 3.5
  trace()
}

const TAG_HEIGHT = 36
const TAG_STEP = TAG_HEIGHT + 3
interface Area {
  height?: number
  x: number
  y: number
  width: number
}
/** Moves a tag up until it no longer lies on another one. */
export function freePlace(wanted: Area, taken: readonly Area[]): Area {
  const place = { ...wanted }
  for (let tries = 0; tries <= taken.length; tries += 1) {
    const hit = taken.find(
      other =>
        place.x < other.x + other.width &&
        other.x < place.x + place.width &&
        place.y < other.y + (other.height ?? TAG_STEP) &&
        other.y < place.y + TAG_STEP,
    )
    if (!hit) return place
    place.y = hit.y - TAG_STEP
  }
  return place
}

// A cropped head or a busy scoreboard must never pin an unrelated name to the picture edge.
export function playerTagPlace(box: StageBox, width: number, taken: readonly Area[]) {
  const center = box.x + box.width / 2
  const y = box.y - TAG_HEIGHT - 8
  const inset = 32
  if (
    center < inset ||
    center > STAGE_WIDTH - inset ||
    y < inset ||
    box.y >= STAGE_HEIGHT ||
    width > STAGE_WIDTH - 2 * inset ||
    box.width <= 0 ||
    box.height <= 0
  )
    return null
  const x = Math.min(STAGE_WIDTH - width - inset, Math.max(inset, center - width / 2))
  const place = freePlace({ x, y, width }, taken)
  return place.y >= inset && y - place.y <= TAG_STEP ? place : null
}

const NUMBER_FONT = "720 26px 'Archivo Variable', 'Noto Sans TC Variable', sans-serif"
const NAME_FONT = "560 23px 'Archivo Variable', 'Noto Sans TC Variable', sans-serif"
/** Measuring a text on every frame is slow, and there are only a few dozen of them. */
const textWidths = new Map<string, number>()
function widthOf(context: CanvasRenderingContext2D, font: string, text: string) {
  const key = font + text
  let width = textWidths.get(key)
  if (width === undefined) {
    context.font = font
    width = context.measureText(text).width
    if (document.fonts?.check(font, text)) textWidths.set(key, width)
  }
  return width
}

/** Number and name above a player: the number on the colour of the team. */
export function drawTag(
  context: CanvasRenderingContext2D,
  box: StageBox,
  player: OverlayPlayer,
  color: string,
  taken: Area[],
  /** What the player does; it stands where the number is when that is not known. */
  action?: string,
) {
  const first = player.jersey ?? action
  if (!first) return
  const second = [player.jersey ? player.name : null, player.jersey ? action : null]
    .filter(Boolean)
    .join(' · ')
  const number = widthOf(context, NUMBER_FONT, first)
  const name = second ? widthOf(context, NAME_FONT, second) : 0
  const width = number + 24 + (name ? name + 22 : 0)
  const place = playerTagPlace(box, width, taken)
  if (!place) return
  taken.push(place)
  const { x, y } = place
  context.fillStyle = color
  context.fillRect(x, y, number + 24, TAG_HEIGHT)
  context.textBaseline = 'middle'
  context.fillStyle = inkOn(color)
  context.font = NUMBER_FONT
  context.fillText(first, x + 12, y + TAG_HEIGHT / 2 + 1)
  if (!second) return
  context.fillStyle = '#0b0d10e6'
  context.fillRect(x + number + 24, y, width - number - 24, TAG_HEIGHT)
  context.fillStyle = '#ffffff'
  context.font = NAME_FONT
  context.fillText(second, x + number + 34, y + TAG_HEIGHT / 2 + 1)
}

const SURE = 64
/**
 * The court as it was found in this frame: its lines and the places that were measured. The marks
 * of a half have the colour of the team that stands there.
 */
export function drawFoundCourt(
  context: CanvasRenderingContext2D,
  chunks: readonly AnalysisFrameChunk[],
  frame: number,
  rect: Rect,
  colors: { left: string; right: string },
  stabilize = false,
) {
  const chunk = chunks.find(item => localFrame(item, frame) !== null)
  if (!chunk) return
  const local = localFrame(chunk, frame)!
  const fitted = stabilize ? stableCourt(chunk, local) : null
  const start = chunk.courtKeypointFrameOffsets[local] ?? 0
  const end = chunk.courtKeypointFrameOffsets[local + 1] ?? start
  const points = new Map<number, { x: number; y: number }>()
  for (let index = start; index < end; index += 1) {
    const id = chunk.courtKeypointIds[index]
    if (id === undefined || (chunk.courtKeypointConfidences[index] ?? 0) < SURE) continue
    const position = fitted ? fitted.get(id) : chunk.courtKeypointPositions[index]
    if (!position) continue
    points.set(id, {
      x: rect.x + (position.x / MOST) * rect.width,
      y: rect.y + (position.y / MOST) * rect.height,
    })
  }
  if (!points.size) return
  context.save()
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.strokeStyle = '#ffffff'
  context.lineWidth = 3
  context.globalAlpha = 0.7
  context.beginPath()
  for (const path of COURT_LINE_PATHS) {
    let open = false
    for (const id of path) {
      const point = points.get(id)
      if (!point) open = false
      else if (open) context.lineTo(point.x, point.y)
      else {
        context.moveTo(point.x, point.y)
        open = true
      }
    }
  }
  context.stroke()
  const marks = [...points].filter(([id]) => id < COURT_ANCHORS)
  const middle = marks.reduce((sum, [, point]) => sum + point.x, 0) / Math.max(1, marks.length)
  context.globalAlpha = 1
  for (const [, point] of marks) {
    const off = point.x - middle
    context.fillStyle = off < 0 ? colors.left : colors.right
    context.strokeStyle = '#0b0d10'
    context.lineWidth = 3
    context.beginPath()
    context.arc(point.x, point.y, 8, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }
  context.restore()
}
