import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { stretches } from '../court/ballCourtDrawing'
import { ballRoute, ballSpot, flownBetween, flownUntil, lineStrength } from './stageBallRoute'

const hit = (seconds: number, x: number) => ({
  anchor_time_us: String(seconds * 1_000_000),
  actors: [{ court_pos: { x, y: 0.5 } }],
  representative_court_positions: [],
})
const replay = (events: unknown[], track: number[][] | null = null) =>
  ({
    analysis: { contact_events: events, ball_track: track },
  }) as unknown as CoachRallyReplay
/** A serve along the middle that is on the floor after two seconds and bounces. */
const serve = Array.from({ length: 31 }, (_, index) => {
  const at = index / 10
  return [at, at * 9, 4.5, at < 2.01 ? 2 - at : at - 2]
})

describe('ballRoute', () => {
  it('draws a rally that is only a serve, until the ball is down', () => {
    const route = ballRoute(replay([hit(0.5, 0)], serve))!
    expect(route.kind).toBe('space')
    expect(route.stops).toHaveLength(1)
    expect(route.landing).toMatchObject({ at: 1.8 })
    expect(ballSpot(route, 1)).toMatchObject({ x: 0, y: 0, z: 1 })
    expect(ballSpot(route, 2.5)).toBeNull()
    expect(flownUntil(route, 1)).toHaveLength(1)
  })
  it('knows what kind of hit sent the ball on its way', () => {
    const kinds = ['serve', 'spike'].map((kind, index) => ({
      ...hit(0.5 + index, 0.2 + index / 2),
      sequence_index: index,
      ball_event: { kind },
    }))
    expect(ballRoute(replay(kinds, serve))!.stops.map(stop => stop.hit)).toEqual([
      'serve',
      'attack',
    ])
  })
  it('lights a stretch on the drawn way itself', () => {
    const route = ballRoute(replay([hit(0.5, 0)], serve))!
    const lit = flownBetween(route, 0.55, 1.25)
    expect(lit[0]).toMatchObject({ y: 0 })
    expect(lit[0]!.x).toBeCloseTo(0.55 * 9 - 9)
    expect(lit.at(-1)!.x).toBeCloseTo(1.25 * 9 - 9, 1)
    const drawn = flownUntil(route, 1.25).flat()
    for (const spot of lit.slice(1, -1))
      expect(drawn.some(other => other.x === spot.x && other.z === spot.z)).toBe(true)
    expect(flownBetween(route, 1, 1)).toEqual([])
  })
  /** An attack from the left half at 12 m/s that falls into the right one, seen 30 times a second. */
  const spike = (label: string, until = Infinity) => {
    const track = Array.from({ length: 40 }, (_, index) => {
      const past = index / 30
      const fallen = 3 - 2 * past - 4.905 * past * past
      const down = 0.55
      // It touches the floor between two pictures, so its lowest place is still above it.
      return [
        1 + past,
        5 + 12 * past,
        4.5,
        past < down ? fallen : 0.5 + 3 * (past - down) - 4.905 * (past - down) ** 2,
      ]
    }).filter(([at]) => at! < until)
    const event = { ...hit(1, 5 / 18), sequence_index: 1, key_point_id: 'k' }
    event.actors = [{ ...event.actors[0]!, action: { label } } as never]
    return replay([event], track)
  }
  it('knows the landing from the bounce when no picture shows the ball on the floor', () => {
    const { landing } = ballRoute(spike('spiking'))!
    expect(landing?.at).toBeCloseTo(1.53, 1)
    expect(landing?.guessed).toBe(true)
    const after = ballSpot(ballRoute(spike('spiking'))!, landing!.at + 0.2)
    expect(after).toMatchObject({ x: landing!.x, y: landing!.y, z: 0 })
  })
  it('follows an attack that is lost just above the floor, and says that it is calculated', () => {
    const lost = spike('spiking', 1.45)
    const route = ballRoute(lost)!
    expect(route.landing).toMatchObject({ guessed: true })
    expect(route.landing!.x).toBeCloseTo(5 + 12 * 0.6 - 9, 0)
    expect(ballSpot(route, 1.5)).toMatchObject({ guessed: true, strength: 1 })
  })
  it('shows no landing when nobody knows: after a dig, high up, or on the own side', () => {
    const landing = (label: string, until: number) => ballRoute(spike(label, until))!.landing
    expect(landing('digging', 1.45)).toBeNull()
    expect(landing('spiking', 1.2)).toBeNull()
    expect(landing('spiking', 1.3)).toBeNull()
  })
  it('falls back to where the hitters stood', () => {
    const route = ballRoute(replay([hit(2, 1), hit(1, 0)]))!
    expect(route).toMatchObject({ kind: 'floor', track: null })
    expect(ballSpot(route, 1.5)).toMatchObject({ x: 0 })
    expect(ballSpot(route, 2.5)).toBeNull()
    expect(flownUntil(route, 2.5)).toHaveLength(2)
    expect(ballRoute(replay([]))).toBeNull()
    expect(ballRoute(null)).toBeNull()
  })
  const holed = (from: number, to: number) =>
    ballRoute(
      replay(
        [hit(0.5, 0)],
        Array.from({ length: 41 }, (_, index) => [index / 10, index / 2, 4.5, 3]).filter(
          ([at]) => at! <= from || at! >= to,
        ),
      ),
    )!
  it('fills a short hole with a flight and says that it is calculated', () => {
    const route = holed(1, 1.6)
    const middle = ballSpot(route, 1.3)!
    expect(middle).toMatchObject({ guessed: true, strength: 1 })
    expect(middle.x).toBeCloseTo(6.5 - 9)
    expect(middle.z).toBeGreaterThan(3)
    expect(ballSpot(route, 0.8)).toMatchObject({ guessed: false })
    expect(ballSpot(route, 1.8)).toMatchObject({ guessed: false })
    const [flight] = flownUntil(route, 2)
    expect(stretches(flight!).map(item => item.guessed)).toEqual([false, true, false])
  })
  it('lets the ball fade in a long hole and at the end, never hang in the air', () => {
    const route = holed(1, 3.2)
    const fading = ballSpot(route, 1.2)!
    expect(fading.strength).toBeLessThan(1)
    expect(fading.x).toBeGreaterThan(5 - 9)
    expect(ballSpot(route, 1.5)).toBeNull()
    expect(lineStrength(route, 1.05)).toBe(1)
    expect(lineStrength(route, 2.5)).toBe(0)
    expect(ballSpot(route, 3.4)).toMatchObject({ strength: 1 })
    expect(ballSpot(route, 4.5)).toBeNull()
  })
})

describe('the way that the engine has worked out to the end', () => {
  const whole = (landing: object | null) => {
    const base = replay([hit(0.5, 0)], [])
    const points = serve.map(([at, along, across, z]) =>
      at! > 1.15 && at! < 1.65 ? [at, along, across, z, 1] : [at, along, across, z],
    )
    return {
      analysis: { ...base.analysis, ball_track: points, ball_whole: true, ball_landing: landing },
    } as unknown as CoachRallyReplay
  }
  it('is taken as it is, with the same landing for every page', () => {
    const route = ballRoute(whole({ at: 2, along: 18, across: 4.5, seen: true }))!
    expect(route.landing).toEqual({ at: 2, x: 9, y: 0, z: 0 })
    expect(route.track!.at(-1)!.at).toBeCloseTo(2)
    expect(ballSpot(route, 1.4)).toMatchObject({ guessed: true, strength: 1 })
    expect(ballSpot(route, 0.9)).toMatchObject({ guessed: false })
    const [flight] = flownUntil(route, 2)
    expect(stretches(flight!).map(item => item.guessed)).toEqual([false, true, false])
  })
  it('lets the ball bounce on after the landing instead of vanishing', () => {
    const route = ballRoute(whole({ at: 2, along: 18, across: 4.5, seen: false }))!
    expect(route.landing).toMatchObject({ guessed: true })
    const later = ballSpot(route, 2.6)!
    expect(later.strength).toBe(1)
    expect(later.z).toBeGreaterThan(0.4)
    expect(later.x).toBeGreaterThan(9)
  })
  it('invents no landing that the engine does not know', () => {
    expect(ballRoute(whole(null))!.landing).toBeNull()
  })
})

describe('final contacts in the mini court', () => {
  const attack = { ...hit(1, 0.2), ball_event: { kind: 'spike' } }
  const final = { ...hit(1.52, 0.85), actors: [], ball_event: { kind: 'contact', actor: null } }
  const bounce = (min: number, x = 15) =>
    Array.from({ length: 19 }, (_, i) => {
      const dt = (i - 15) / 30
      return [1.5 + dt, x + dt * 8, 4.5, min + (dt < 0 ? -7 : 3) * dt]
    })
  const show = (track: number[][], mark: unknown = final) =>
    ballRoute(replay([attack, mark], track))?.landing
  it('takes the descending floor sample even when the last contact is one frame late', () => {
    const track = bounce(0.15)
    expect(show(track)).toMatchObject({ at: 1.5, x: 6, z: 0.15 })
    expect(show(track)?.guessed).toBeUndefined()
    expect(show(track, { ...final, ball_event: { kind: 'receive' } })).toBeNull()
  })
  it('marks inferred rebounds separately, skipping contested ones and the net', () => {
    expect(show(bounce(0.5))).toMatchObject({ guessed: true, at: 1.5 })
    expect(show(bounce(0.5), { ...final, actors: [{ association_confidence: 0.9 }] })).toBeNull()
    expect(show(bounce(0.5, 9))).toBeNull()
    expect(show(bounce(1.9, 9))).toBeNull()
    // A single rising sample is not enough to confirm a bounce.
    expect(show(bounce(0.5).slice(0, 17))).toBeNull()
  })
  it('never paints the last airborne sample as a landing when a flight is cut short', () => {
    const track = Array.from({ length: 15 }, (_, i) => {
      const t = i / 30
      return [1 + t, 6 + 13 * t, 4.5, 3 - 3 * t - 4.905 * t * t]
    })
    const down = show(track)
    expect(down?.guessed).toBe(true)
    expect(down!.at).toBeGreaterThan(track.at(-1)![0]!)
    expect(down!.z).toBeCloseTo(0.2)
    expect(show(track.slice(0, 10))).toBeNull()
    expect(show(track.slice(0, 6).concat(track.slice(12)))).toBeNull()
  })
})

describe('the flights of a route', () => {
  const stop = (at: number, x: number, z = 2) => ({ at, x, y: 0, z })
  const route = {
    kind: 'space' as const,
    stops: [stop(0, 0), stop(1, 2)],
    track: Array.from({ length: 31 }, (_, i) => stop(i / 15, i / 15, i === 30 ? 0 : 2)),
    landing: stop(2, 2, 0),
    after: [stop(2.2, 3, 0.4), stop(2.6, 5, 0.1)],
  }
  it('ends the line where the ball came down while the ball rolls on', () => {
    expect(ballSpot(route, 2.6)!.x).toBeCloseTo(5)
    const last = flownUntil(route, 2.6).at(-1)!.at(-1)!
    expect(last.x).toBeCloseTo(2, 2)
    expect(last.z).toBeCloseTo(0, 1)
  })
  it('takes a route apart once, and only the newest flight grows', () => {
    const early = flownUntil(route, 1.5)
    const late = flownUntil(route, 1.8)
    expect(late[0]).toBe(early[0])
    expect(late[1]!.length).toBeGreaterThan(early[1]!.length)
    expect(late[1]!.at(-1)!.x).toBeCloseTo(1.8, 2)
    expect(flownUntil(route, 0)).toEqual([[expect.objectContaining({ x: 0 })]])
  })
})
