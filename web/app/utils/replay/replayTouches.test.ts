import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { parseReplayLayers } from '~/composables/replay/useReplayLayers'
import { freeSpot, touchNow } from './replayOverlay'
import { pointOnCurve, routeAt, routeCurve, routeProgress, type ReplayRoute } from './replayRoutes'
import { namedTracks, personLabel, replayTouches, touchIndexAt, trackSides } from './replayTouches'

const event = (index: number, frame: number, extra: object = {}) => ({
  key_point_id: `k${index}`,
  sequence_index: index,
  is_terminal: false,
  anchor_frame_index: String(frame),
  resolved_frame_index: null,
  anchor_time_us: String(Math.round((frame / 60) * 1_000_000)),
  ball_event: null,
  ball: { state: 'observed', frame_index: null, frame_pos: { x: 0.5, y: 0.5 } },
  actors: [],
  candidates: [],
  ...extra,
})
const replay = {
  analysis: {
    tracks: [
      { track_id: 9, court_side: 'left', identity: null },
      { track_id: 4, court_side: 'right', identity: { name: 'Tsai', jersey_number: '13' } },
      { track_id: 10, court_side: 'unknown', identity: null },
    ],
    contact_events: [
      event(0, 79, {
        ball_event: {
          kind: 'serve',
          result: 'success',
          actor: { jersey_number: '15', name: 'Monib Sheikh', track_id: null },
        },
      }),
      event(1, 133, { actors: [{ track_id: 4, action: { label: 'setting' } }] }),
      event(2, 200, { detection_evidence: { ball_3d: { height_m: 0 } } }),
    ],
    paths: [{ start_key_point_id: 'k0', start_court_positions: [{ track_id: 9 }] }],
  },
} as unknown as CoachRallyReplay

describe('replayTouches', () => {
  const touches = replayTouches(replay)

  it('names a touch from the label and finds its figure through the route', () => {
    expect(touches[0]).toMatchObject({
      label: '發球',
      group: 'serve',
      result: '成功',
      trackId: 9,
      side: 'left',
    })
    expect(personLabel(touches[0]!.person)).toBe('#15 Monib Sheikh')
  })
  it('uses the name of a known track', () => {
    expect(personLabel(touches[1]!.person)).toBe('#13 Tsai')
  })
  it('never falls back to a track number', () => {
    expect(personLabel(null)).toBeNull()
    expect(personLabel({ jersey: null, name: null })).toBeNull()
  })
  it('calls the end on the floor a landing, but not a touch in the air', () => {
    expect(touches[2]).toMatchObject({ label: '落點', landing: true })
    const high = structuredClone(replay)
    high.analysis!.contact_events[2]!.detection_evidence = { ball_3d: { height_m: 2.4 } }
    expect(replayTouches(high)[2]!.landing).toBe(false)
  })
  it('adds the floor when the last touch says when the ball came down', () => {
    const seen = structuredClone(replay)
    seen.analysis!.contact_events[2]!.detection_evidence = {
      ball_3d: { height_m: 2.4, lands: { after_s: 0.5, court_pos: { x: 0.2, y: 0.4 } } },
    }
    const all = replayTouches(seen)
    expect(all).toHaveLength(4)
    expect(all[3]).toMatchObject({ label: '落點', landing: true, trackId: null })
    expect(all[3]!.seconds).toBeCloseTo(all[2]!.seconds + 0.5)
  })
  it('leaves out people without a team', () => {
    expect([...trackSides(replay).keys()]).toEqual([9, 4])
    expect([...namedTracks(replay).keys()]).toEqual([4])
  })
  it('knows the touch at a frame', () => {
    expect([0, 79, 150, 999].map(frame => touchIndexAt(touches, frame))).toEqual([-1, 0, 1, 2])
  })
  it('shows a name only around its touch', () => {
    expect(touchNow(touches, 79, 60)?.id).toBe('k0')
    expect(touchNow(touches, 20, 60)).toBeNull()
    expect(touchNow(touches, 400, 60)).toBeNull()
    // Between two touches the nearer one counts.
    expect(touchNow(touches, 120, 60)?.id).toBe('k1')
  })
})

describe('routes', () => {
  const route = (startFrame: number, endFrame: number) => ({ startFrame, endFrame }) as ReplayRoute
  it('follows the picture', () => {
    const routes = [route(79, 133), route(133, 200)]
    expect([0, 100, 133, 900].map(frame => routeAt(routes, frame))).toEqual([0, 0, 1, 1])
    expect(routeAt([], 3)).toBe(-1)
    expect(routeProgress(routes[0]!, 106)).toBeCloseTo(0.5)
    expect(routeProgress(routes[0]!, 900)).toBe(1)
  })
  it('starts and ends the curve at the ends of the route', () => {
    const curve = routeCurve({ x: 0, y: 0 }, { x: 300, y: 900 }, 0)
    expect(pointOnCurve(curve, 0)).toEqual({ x: 0, y: 0 })
    expect(pointOnCurve(curve, 1)).toEqual({ x: 300, y: 900 })
  })
})

it('moves a plate off another one', () => {
  const area = { x: 0, y: 100, width: 80, height: 22 }
  expect(freeSpot(area, [])).toEqual(area)
  expect(freeSpot(area, [{ x: 40, y: 110, width: 80, height: 22 }]).y).toBe(85)
})

it('reads damaged layer settings as the defaults', () => {
  expect(parseReplayLayers(null)).toEqual({
    on: true,
    ball: true,
    boxes: false,
    names: true,
    court: true,
    courtSize: 'medium',
    courtTurn: true,
    courtPlace: 'top',
    speed: true,
    speedPlace: 'bottom',
    lines: false,
    allNames: false,
    reelHits: 'deciding',
    actions: true,
    map: false,
  })
  expect(parseReplayLayers({ boxes: true, map: 'yes' })).toMatchObject({ boxes: true, map: false })
})
