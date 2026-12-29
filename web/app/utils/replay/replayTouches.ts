import { replayContacts } from './replayFlight'
import { hitReadings, type SpeedReading } from './hitSpeed'
import type { CoachRallyReplay, ReplayContactEvent } from '~/lib/coach/coachDomain'
import { coachBallType } from '../coach/coachPlayerActions'
import { hitGroup, type HitGroup } from './hitColors'

export type CourtSide = 'left' | 'right'

export interface ReplayPerson {
  jersey: string | null
  name: string | null
}
/** One touch of the ball, ready to be shown. */
export interface ReplayTouch {
  id: string
  index: number
  frame: number
  seconds: number
  group: HitGroup
  /** 發球, 接發, 舉球 ... or 落點 where the ball hits the floor. */
  label: string
  result: '成功' | '失敗' | null
  landing: boolean
  person: ReplayPerson | null
  trackId: number | null
  side: CourtSide | null
  /** Where the ball is in the picture, in shares of it. */
  ball: { x: number; y: number } | null
  /** Of a serve or an attack, when it can be told. */
  kmh: number | null
  flightStart?: number
  /** The stretch that told the speed. */
  samples?: SpeedReading['samples']
}

const FLOOR_M = 0.8
const GROUND_M = 0.25

function ballHeight(event: ReplayContactEvent) {
  const evidence = event.detection_evidence as { ball_3d?: { height_m?: unknown } } | null
  const height = evidence?.ball_3d?.height_m
  return typeof height === 'number' ? height : null
}
/** Seconds from the last touch until the ball is on the floor, when that was seen. */
function landsAfter(event: ReplayContactEvent) {
  const evidence = event.detection_evidence as {
    ball_3d?: { lands?: { after_s?: unknown } }
  } | null
  const after = evidence?.ball_3d?.lands?.after_s
  return typeof after === 'number' && after > 0 ? after : null
}
const courtSide = (value: string | null | undefined): CourtSide | null =>
  value === 'left' || value === 'right' ? value : null

/** 「#9 Name」, or as much of it as is known. Never an internal track number. */
export function personLabel(person: ReplayPerson | null) {
  if (!person) return null
  return [person.jersey && `#${person.jersey}`, person.name].filter(Boolean).join(' ') || null
}

export function replayTouches(replay: CoachRallyReplay | null): ReplayTouch[] {
  const analysis = replay?.analysis
  if (!analysis) return []
  const events = replayContacts(analysis)
  const tracks = new Map(analysis.tracks.map(track => [track.track_id, track]))
  const last = events.at(-1)
  const speeds = hitReadings(replay, events)
  const touches = events.map((event, index): ReplayTouch => {
    const actor = event.ball_event?.actor ?? null
    // Somebody may have named the player without choosing the figure in the picture. The route then
    // still knows who stood at the ball.
    const trackId =
      actor?.track_id ??
      event.actors[0]?.track_id ??
      analysis.paths.find(path => path.start_key_point_id === event.key_point_id)
        ?.start_court_positions[0]?.track_id ??
      null
    const track = trackId === null ? undefined : tracks.get(trackId)
    const height = ballHeight(event)
    const landing =
      event === last && !actor && trackId === null && (height === null || height < FLOOR_M)
    const type = coachBallType(events, event)
    const identity = actor ?? track?.identity ?? null
    const result = event.ball_event?.result
    const reading = speeds.get(event.key_point_id)
    return {
      id: event.key_point_id,
      index,
      frame: Number(event.resolved_frame_index ?? event.anchor_frame_index),
      seconds: Number(event.anchor_time_us) / 1_000_000,
      group: landing ? 'other' : hitGroup(type.key),
      label: landing
        ? '落點'
        : index === 0 && type.key === 'serve_receive'
          ? '接發（沒抓到發球）'
          : type.label,
      result: landing || !result ? null : result === 'success' ? '成功' : '失敗',
      landing,
      person: identity
        ? { jersey: identity.jersey_number || null, name: identity.name || null }
        : null,
      trackId,
      side: courtSide(track?.court_side),
      ball: event.ball.frame_pos,
      kmh: reading?.kmh ?? null,
      ...(reading?.samples.length ? { samples: reading.samples } : {}),
      ...(reading?.inFlight ? { flightStart: reading.samples[0]?.[0] } : {}),
    }
  })
  const end = touches.at(-1)
  const after = last && landsAfter(last)
  // So low it is the floor already, and what follows is a bounce.
  const low = last ? ballHeight(last) : null
  if (end && !end.landing && after != null && end.seconds > 0 && (low === null || low > GROUND_M))
    touches.push({
      ...end,
      id: `${end.id}:floor`,
      index: touches.length,
      frame: end.frame + Math.round((after * end.frame) / end.seconds),
      seconds: end.seconds + after,
      group: 'other',
      label: '落點',
      result: null,
      landing: true,
      person: null,
      trackId: null,
      side: null,
      ball: null,
      kmh: null,
      flightStart: undefined,
    })
  return touches
}

/** The last touch up to this frame, or -1 before the first one. */
export function touchIndexAt(touches: readonly Pick<ReplayTouch, 'frame'>[], frame: number) {
  let index = -1
  while (index + 1 < touches.length && touches[index + 1]!.frame <= frame) index += 1
  return index
}

/** Players who are known for the whole rally, by the number of their track. */
export function namedTracks(replay: CoachRallyReplay | null) {
  return new Map(
    (replay?.analysis?.tracks ?? []).flatMap(track =>
      track.identity
        ? [
            [
              track.track_id,
              {
                jersey: track.identity.jersey_number || null,
                name: track.identity.name || null,
              },
            ] as const,
          ]
        : [],
    ),
  )
}

/** The kit side of every track. People without one (referees, ball kids) are left out. */
export function trackSides(replay: CoachRallyReplay | null) {
  return new Map(
    (replay?.analysis?.tracks ?? []).flatMap(track => {
      const side = courtSide(track.court_side)
      return side ? [[track.track_id, side] as const] : []
    }),
  )
}
