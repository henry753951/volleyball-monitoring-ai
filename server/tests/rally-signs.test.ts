import { describe, expect, it } from 'vitest'
import {
  celebratingSide,
  isWhole,
  landingWinner,
  readActivities,
  readRallySigns,
  serveFlight,
  wasPlayed,
} from '../src/domain/rally-signs.js'

const FPS = 60
type Row = [number, number, number, number]
/** A ball that moves along the court from one place to another. */
const fly = (from: number, to: number, start: number, frames: number, height = 3): Row[] =>
  Array.from({ length: frames + 1 }, (_, index) => [
    start + index,
    from + ((to - from) * index) / frames,
    4,
    height,
  ])
const play = (label: string, from: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    frame_index: from + index,
    label,
    confidence: 0.9,
  }))

describe('the flight of a serve', () => {
  it('names the end it came from', () => {
    expect(serveFlight(fly(-1, 15, 60, 60), FPS)).toBe('LEFT')
    expect(serveFlight(fly(18.5, 4, 60, 60), FPS)).toBe('RIGHT')
  })
  it('does not count the toss or the way of the ball to the server', () => {
    const toss = [...fly(0, 0.3, 0, 60), ...fly(0.3, 14, 61, 55)]
    expect(serveFlight(toss, FPS)).toBe('LEFT')
    expect(serveFlight(fly(1, 17, 0, 240, 0.2), FPS)).toBeNull()
  })
  it('is no attack over the net and no jump of the measurement', () => {
    expect(serveFlight(fly(7, 15, 0, 30), FPS)).toBeNull()
    expect(serveFlight(fly(0, 18, 0, 4), FPS)).toBeNull()
    expect(serveFlight([], FPS)).toBeNull()
  })
})

describe('the end of a rally', () => {
  const touch = (side: 'LEFT' | 'RIGHT', action: string) => ({ frame: 100, side, action })
  const fall = (x: number): Row[] => [
    [110, x, 4, 1.2],
    [115, x, 4, 0.2],
    [120, x, 4, 0.7],
  ]
  it('gives the point against the half the ball fell in', () => {
    expect(landingWinner(fall(14), touch('LEFT', 'spiking'), FPS)).toBe('LEFT')
    expect(landingWinner(fall(3), touch('LEFT', 'spiking'), FPS)).toBe('RIGHT')
    expect(landingWinner(fall(9.1), touch('LEFT', 'spiking'), FPS)).toBeNull()
  })
  it('gives it against a dig that nobody followed, but judges no unseen attack', () => {
    expect(landingWinner([], touch('RIGHT', 'digging'), FPS)).toBe('LEFT')
    expect(landingWinner([], touch('RIGHT', 'spiking'), FPS)).toBeNull()
    expect(landingWinner(fall(14), undefined, FPS)).toBeNull()
  })
  it('counts only a clear majority of the celebration, in both spellings', () => {
    const right = readActivities(play('right winpoint', 500, 20))
    expect(celebratingSide(right, 400, FPS)).toBe('RIGHT')
    expect(celebratingSide(readActivities(play('r_winpoint', 500, 20)), 400, FPS)).toBe('RIGHT')
    expect(celebratingSide(right, 600, FPS)).toBeNull()
    const both = [...right, ...readActivities(play('left winpoint', 500, 10))]
    expect(celebratingSide(both, 400, FPS)).toBeNull()
  })
})

describe('one analysis', () => {
  const domain = {
    tracks: [{ track_id: 1, court_side: 'right' }],
    contact_events: [
      { anchor_frame_index: '60', actors: [] },
      {
        anchor_frame_index: '130',
        actors: [{ track_id: 1, court_pos: { x: 0.8 }, action: { label: 'digging' } }],
      },
    ],
    extensions: {
      canonical_frame_count: 240,
      group_activity: {
        frames: [
          ...play('left serve', 0, 90),
          ...play('left serve', 150, 30),
          ...play('left winpoint', 200, 30),
        ],
      },
      ball_trajectory_3d: {
        axes: ['frame_index', 'along_court_m', 'across_court_m', 'height_m'],
        frames: fly(0, 15, 60, 60),
      },
    },
  }
  it('is read into the few signs that count', () => {
    const signs = readRallySigns(domain, FPS)!
    expect(signs).toMatchObject({ flight: 'LEFT', celebrating: 'LEFT', landing: 'LEFT' })
    // What is called a serve after the reception is none.
    expect(signs.serving!.left).toBeCloseTo(1.35)
  })
  it('says nothing about serves when the model has no name for them', () => {
    const older = {
      extensions: {
        canonical_frame_count: 240,
        group_activity: { frames: play('l_pass', 0, 90) },
      },
    }
    expect(readRallySigns(older, FPS)).toMatchObject({ serving: null, flight: null })
    expect(readRallySigns({}, FPS)).toBeNull()
    expect(readRallySigns(null, FPS)).toBeNull()
  })
})

describe('whether a piece was a rally', () => {
  const signs = (left: number, flight: 'LEFT' | null = null) => ({
    flight,
    serving: { left, right: 0 },
    whole: false,
    celebrating: null,
    landing: null,
  })
  it('keeps a rally of which no touch was found', () => {
    const film = (...parts: [string, number][]) =>
      parts.flatMap(([label, count]) => readActivities(play(label, 0, count)))
    const short = film(
      ['left winpoint', 30],
      ['right serve', 20],
      ['left pass', 20],
      ['left winpoint', 70],
    )
    expect(isWhole(short, FPS)).toBe(true)
    expect(wasPlayed({ ...signs(0.3), whole: true }, 0, false)).toBe(true)
    // A server who waits while the others still cheer: nobody plays in between.
    expect(isWhole(film(['left serve', 90], ['right winpoint', 200]), FPS)).toBe(false)
    expect(isWhole(film(['left pass', 90], ['left serve', 90]), FPS)).toBe(false)
  })
  it('leaves out a replay and players who walk back', () => {
    expect(wasPlayed(signs(0.1), 3, false)).toBe(false)
    expect(wasPlayed(signs(2), 0, false)).toBe(false)
  })
  it('keeps a missed serve without another touch, and a rally whose serve was named', () => {
    expect(wasPlayed(signs(1, 'LEFT'), 0, false)).toBe(true)
    expect(wasPlayed(signs(1), 3, false)).toBe(true)
    expect(wasPlayed(signs(0), 1, true)).toBe(true)
    // The serve was cut off or not seen, but nobody rallies like this in a pause.
    expect(wasPlayed(signs(0), 4, false)).toBe(true)
    // Somebody who serves once without anybody else is no rally by the name alone.
    expect(wasPlayed(signs(1), 1, false)).toBe(false)
  })
  it('goes by the touches alone without signs', () => {
    expect(wasPlayed(null, 1, false)).toBe(true)
    expect(wasPlayed({ ...signs(0), serving: null }, 0, false)).toBe(false)
  })
})
