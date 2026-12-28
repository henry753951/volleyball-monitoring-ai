import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { flightKmh, hitSpeeds } from './hitSpeed'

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
