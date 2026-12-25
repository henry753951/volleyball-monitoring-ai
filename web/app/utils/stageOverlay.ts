import {
  ANALYSIS_BALL_FLAG,
  ANALYSIS_PLAYER_FLAG,
  type AnalysisFrameChunk,
} from '@volleyball-monitoring/contracts'
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { STAGE_HEIGHT, STAGE_WIDTH } from '~/lib/stageMotion'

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
/** Farther than this in one frame is another ball, or a wrong one. */
const LONGEST_STEP = 0.07 * Math.hypot(STAGE_WIDTH, STAGE_HEIGHT)
const BALL = '#f7cf47'

/** Where a video lies that fills the stage and is cut at its edges, like `object-fit: cover`. */
export function coverRect(videoWidth: number, videoHeight: number) {
  if (videoWidth <= 0 || videoHeight <= 0)
    return { x: 0, y: 0, width: STAGE_WIDTH, height: STAGE_HEIGHT }
  const scale = Math.max(STAGE_WIDTH / videoWidth, STAGE_HEIGHT / videoHeight)
  const [width, height] = [videoWidth * scale, videoHeight * scale]
  return { x: (STAGE_WIDTH - width) / 2, y: (STAGE_HEIGHT - height) / 2, width, height }
}
type Rect = ReturnType<typeof coverRect>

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
    if (last && gap <= 2 && Math.hypot(spot.x - last.x, spot.y - last.y) <= LONGEST_STEP * gap)
      stretches.at(-1)!.push(spot)
    else stretches.push([spot])
  }
  return stretches
}

export function drawTrail(
  context: CanvasRenderingContext2D,
  stretches: readonly StageSpot[][],
  frame: number,
) {
  // Round ends would lie over each other and show as beads.
  context.lineCap = 'butt'
  context.strokeStyle = BALL
  for (const stretch of stretches)
    for (let index = 1; index < stretch.length; index += 1) {
      const [from, to] = [stretch[index - 1]!, stretch[index]!]
      const fresh = 1 - (frame - to.frame) / (TRAIL_FRAMES + 1)
      context.globalAlpha = 0.15 + fresh * 0.85
      context.lineWidth = 3 + fresh * 9
      context.beginPath()
      context.moveTo(from.x, from.y)
      context.lineTo(to.x, to.y)
      context.stroke()
    }
  context.globalAlpha = 1
  const ball = stretches.at(-1)?.at(-1)
  if (!ball || frame - ball.frame > 1) return
  context.lineWidth = 7
  context.strokeStyle = '#0b0d1099'
  context.beginPath()
  context.arc(ball.x, ball.y, 17, 0, 7)
  context.stroke()
  context.lineWidth = 3.5
  context.strokeStyle = BALL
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
  x: number
  y: number
  width: number
}
/** Moves a tag up until it no longer lies on another one. */
export function freePlace(wanted: Area, taken: readonly Area[]): Area {
  const place = { ...wanted }
  for (let tries = 0; tries < 4; tries += 1) {
    const hit = taken.find(
      other =>
        place.x < other.x + other.width &&
        other.x < place.x + place.width &&
        Math.abs(place.y - other.y) < TAG_STEP,
    )
    if (!hit) return place
    place.y = hit.y - TAG_STEP
  }
  return place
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

/** Number and name above a player, on the graphite of the score with an edge in the kit colour. */
export function drawTag(
  context: CanvasRenderingContext2D,
  box: StageBox,
  player: OverlayPlayer,
  color: string,
  taken: Area[],
) {
  if (!player.jersey) return
  const number = widthOf(context, NUMBER_FONT, player.jersey)
  const name = player.name ? widthOf(context, NAME_FONT, player.name) : 0
  const width = 14 + number + (name ? 10 + name : 0) + 12
  const place = freePlace(
    {
      x: Math.min(STAGE_WIDTH - width - 8, Math.max(8, box.x + (box.width - width) / 2)),
      y: Math.max(8, box.y - TAG_HEIGHT - 8),
      width,
    },
    taken,
  )
  taken.push(place)
  const { x, y } = place
  context.fillStyle = '#14171ce6'
  context.fillRect(x, y, width, TAG_HEIGHT)
  context.fillStyle = color
  context.fillRect(x, y, 4, TAG_HEIGHT)
  context.textBaseline = 'middle'
  context.fillStyle = '#ffffff'
  context.font = NUMBER_FONT
  context.fillText(player.jersey, x + 14, y + TAG_HEIGHT / 2 + 1)
  if (!player.name) return
  context.fillStyle = '#dfe4ea'
  context.font = NAME_FONT
  context.fillText(player.name, x + 24 + number, y + TAG_HEIGHT / 2 + 1)
}

const HIT_FONT = "700 30px 'Archivo Variable', 'Noto Sans TC Variable', sans-serif"
const WHO_FONT = "500 25px 'Archivo Variable', 'Noto Sans TC Variable', sans-serif"
const LABEL_HEIGHT = 46

/** What just happened, at the place where it happened. */
export function drawHitLabel(
  context: CanvasRenderingContext2D,
  at: { x: number; y: number },
  label: string,
  who: string | null,
  color: string,
  strength: number,
) {
  const first = widthOf(context, HIT_FONT, label)
  const second = who ? widthOf(context, WHO_FONT, who) : 0
  const width = 18 + first + (second ? 12 + second : 0) + 16
  const x = Math.min(STAGE_WIDTH - width - 12, Math.max(12, at.x + 34))
  const y = Math.max(12, at.y - LABEL_HEIGHT - 22)
  context.globalAlpha = strength
  context.strokeStyle = '#ffffffb0'
  context.lineWidth = 2.5
  context.beginPath()
  context.moveTo(at.x + 14, at.y - 10)
  context.lineTo(x, y + LABEL_HEIGHT)
  context.stroke()
  context.fillStyle = '#14171cf0'
  context.fillRect(x, y, width, LABEL_HEIGHT)
  context.fillStyle = color
  context.fillRect(x, y, 5, LABEL_HEIGHT)
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillStyle = '#ffffff'
  context.font = HIT_FONT
  context.fillText(label, x + 18, y + LABEL_HEIGHT / 2 + 1)
  if (who) {
    context.fillStyle = '#dfe4ea'
    context.font = WHO_FONT
    context.fillText(who, x + 30 + first, y + LABEL_HEIGHT / 2 + 1)
  }
  context.globalAlpha = 1
}

/** The speed flies along beside the ball. */
export function drawSpeed(
  context: CanvasRenderingContext2D,
  at: { x: number; y: number },
  kmh: number,
) {
  const text = `約 ${kmh} km/h`
  const width = widthOf(context, WHO_FONT, text) + 20
  const x = Math.min(STAGE_WIDTH - width - 12, Math.max(12, at.x + 26))
  const y = Math.min(STAGE_HEIGHT - 48, at.y + 18)
  context.fillStyle = '#14171cd9'
  context.fillRect(x, y, width, 36)
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillStyle = BALL
  context.font = WHO_FONT
  context.fillText(text, x + 10, y + 19)
}
