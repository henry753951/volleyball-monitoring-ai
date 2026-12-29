import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { flightKmh, hitSpeeds, hitReadings } from './hitSpeed'

describe('the speed of an attack', () => {
  it('comes from the way and the time', () => {
    // Nine metres and a bit in 0.4 seconds.
    expect(flightKmh({ x: -1, y: 0 }, { x: 8, y: 0, z: 0.7 }, 0.4)).toBe(83)
  })
  it('stays unknown for tips, for balls that did not cross and for impossible figures', () => {
    expect(flightKmh({ x: -1, y: 0 }, { x: 2, y: 0, z: 0.7 }, 0.4)).toBeNull()
    expect(flightKmh({ x: -8, y: 0 }, { x: -1, y: 0, z: 0.7 }, 0.4)).toBeNull()
    expect(flightKmh({ x: -1, y: 0 }, { x: 9, y: 0, z: 0 }, 0.21)).toBeNull()
    expect(flightKmh({ x: -1, y: 0 }, { x: 8, y: 0, z: 0.7 }, 1.2)).toBeNull()
  })
})

it('takes what was measured on the film, and nothing where the block came at once', () => {
  const event = (id: string, at: number, kind: string, speed: number | null) => ({
    key_point_id: id,
    anchor_time_us: String(at * 1e6),
    ball_event: { kind },
    actors: [],
    detection_evidence: {
      ball_3d: {
        speed_after_mps: speed,
        speed_method: 'sight_lines_v1',
        speed_path: [
          [0, 8, 4, 2.8],
          [0.1, 6, 4, 2.4],
        ],
      },
    },
  })
  const events = [
    event('a', 1, 'serve', 20),
    event('b', 3, 'spike', 22),
    event('c', 4, 'spike', null),
  ]
  const track = [0, 0.03, 0.07, 0.1].map(t => [4 + t, 8 - t * 9, 4, 2.8])
  const found = hitReadings({
    analysis: { contact_events: [...events, event('d', 4.2, 'block', null)], ball_track: track },
  } as unknown as CoachRallyReplay)
  expect(found.get('b')).toMatchObject({
    kmh: 79,
    samples: [
      [3, 8, 4, 2.8],
      [3.1, 6, 4, 2.4],
    ],
  })
  expect(found.get('a')?.kmh).toBe(72)
  expect(found.has('c')).toBe(false)
})

describe('Mono launch speeds', () => {
  const hit = (kind: string, at: number, speed?: number, x?: number) => ({
    key_point_id: kind,
    anchor_time_us: String(Math.round(at * 1e6)),
    ball_event: { kind },
    actors: x == null ? [] : [{ court_pos: { x, y: 0.5 } }],
    detection_evidence: { ball_3d: { speed_after_mps: speed } },
  })
  const speeds = (events: unknown[], track?: number[][]) =>
    hitSpeeds({
      analysis: { contact_events: events, ball_track: track },
    } as unknown as CoachRallyReplay)

  it('keeps both launch speeds without player positions when a block follows the measurement', () => {
    const result = speeds([
      hit('block', 7.566667, 3.8),
      hit('serve', 1.2, 17.2),
      hit('spike', 7.433333, 9.6),
    ])
    expect([...result]).toEqual([
      ['serve', 62],
      ['spike', 35],
    ])
  })

  const flight = [
    [1.01, 7, 4, 3],
    [1.045, 7.7, 4, 3],
    [1.08, 8.4, 4, 3],
  ]
  it('only measures up to a quick block and ignores the rebound in Mono’s 120 ms speed', () => {
    const attack = hit('spike', 1, 11)
    const track = [...flight, [1.11, 8, 4, 3]]
    expect(speeds([attack, hit('block', 1.11)], track).get('spike')).toBe(72)
    expect(speeds([attack, hit('block', 1.05)], track).size).toBe(0)
    expect(speeds([attack, hit('block', 1.08)], track).size).toBe(0)
  })
  it('uses a continuous track if the event lacks speed, rejecting a gap or sudden reversal', () => {
    const events = [hit('serve', 1)]
    expect(speeds(events, flight).get('serve')).toBe(72)
    expect(speeds(events, [flight[0]!, flight[1]!, [1.11, 9, 4, 3]]).size).toBe(0)
    expect(speeds(events, [flight[0]!, flight[1]!, [1.08, 7.1, 4, 3]]).size).toBe(0)
    expect(speeds([hit('spike', 1, 99)]).size).toBe(0)
  })
  it('still estimates an unblocked attack from its endpoints when launch data is missing', () => {
    const spike = hit('spike', 1, undefined, 0.25)
    expect(speeds([spike, hit('receive', 1.4, undefined, 0.75)]).get('spike')).toBe(83)
    expect(speeds([spike, hit('block', 1.4, undefined, 0.75)]).size).toBe(0)
  })
})

it('uses a continuous departure after an early tag, not the incoming set or the later dig', () => {
  const replay = {
    analysis: {
      contact_events: [
        {
          key_point_id: 'a',
          anchor_time_us: '1000000',
          ball_event: { kind: 'spike' },
          actors: [],
          detection_evidence: { ball_3d: { speed_after_mps: 10.3 } },
        },
        {
          key_point_id: 'b',
          anchor_time_us: '1200000',
          ball_event: { kind: 'receive' },
          actors: [],
        },
      ],
      ball_track: [
        [1, 10.1, 2.18, 3.49],
        [1.033, 9.97, 2.27, 3.37],
        [1.066, 9.84, 2.36, 3.24],
        [1.1, 9.29, 2.27, 3.24],
        [1.133, 8.76, 2.19, 3.23],
        [1.166, 8.22, 2.11, 3.21],
        [1.2, 9, 4, 3],
      ],
    },
  } as unknown as CoachRallyReplay
  const reading = hitReadings(replay).get('a')!
  expect(reading.kmh).toBe(59)
  expect(reading.samples.map(p => p[0])).toEqual([1.066, 1.1, 1.133, 1.166])
})

it('uses the contact and two later samples before a block, never the rebound', () => {
  const replay = {
    analysis: {
      contact_events: [
        {
          key_point_id: 'a',
          anchor_time_us: '1000000',
          ball_event: { kind: 'spike' },
          actors: [],
          detection_evidence: {
            ball_3d: { speed_after_mps: 3, height_m: 3, court_pos: { x: 0.45, y: 0.5 } },
          },
        },
        { key_point_id: 'b', anchor_time_us: '1067000', ball_event: { kind: 'block' }, actors: [] },
      ],
      ball_track: [
        [1.017, 8.44, 4.5, 3],
        [1.05, 9.1, 4.5, 3],
        [1.067, 8.9, 4.5, 3],
      ],
    },
  } as unknown as CoachRallyReplay
  expect(hitSpeeds(replay).get('a')).toBe(72)
})

it('distinguishes a delayed observation of a serve from launch and stops before reception', () => {
  const replay = {
    analysis: {
      contact_events: [
        { key_point_id: 'a', anchor_time_us: '1000000', ball_event: { kind: 'serve' }, actors: [] },
        {
          key_point_id: 'b',
          anchor_time_us: '1700000',
          ball_event: { kind: 'receive' },
          actors: [],
        },
      ],
      ball_track: Array.from({ length: 5 }, (_, i) => [1.17 + i / 30, 15 - i * 0.5, 4, 3]),
    },
  } as unknown as CoachRallyReplay
  expect(hitReadings(replay).get('a')).toMatchObject({ inFlight: true, kmh: 54 })
  replay.analysis!.contact_events[1]!.anchor_time_us = '1300000'
  expect(hitReadings(replay).has('a')).toBe(false)
})
