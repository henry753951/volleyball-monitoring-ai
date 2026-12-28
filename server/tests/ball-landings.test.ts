import type { BallPath, BallPathPoint } from '@volleyball-monitoring/contracts'
import { expect, it } from 'vitest'
import { landingOf } from '../src/services/ball-landings.js'

const teams = { left: 'L', right: 'R' }
const hit = { anchor_time_us: '2000000', court_side: 'left' }
const old = (points: BallPathPoint[]): BallPath => ({ points, whole: false, landing: null })
const lands = (x: number, y: number) =>
  landingOf(
    hit,
    old([
      [2, 8, 4, 0.1],
      [2.3, 9, 4, 2],
      [2.6, x, y, 0.2],
    ]),
    teams,
  )

it('gives the point to the team on whose court the ball does not lie', () => {
  expect(lands(14, 4)).toMatchObject({ place: 'in', winner_team_id: 'L' })
  expect(lands(3, 4)).toMatchObject({ place: 'in', winner_team_id: 'R' })
})
it('counts a ball that is out against the last touch', () => {
  expect(lands(20, 4)).toMatchObject({ place: 'out', winner_team_id: 'R' })
})
it('says nothing near a line or about a ball that never came down', () => {
  expect(lands(17.8, 4)).toBeNull()
  expect(landingOf(hit, old([[2.3, 9, 4, 2]]), teams)).toBeNull()
})
it('goes by the landing of the engine, and only when it was seen', () => {
  const path = (seen: boolean): BallPath => ({
    points: [
      [2, 8, 4, 2],
      [2.5, 3, 4, 0.1],
    ],
    whole: true,
    landing: { at: 2.5, along: 14, across: 4, seen },
  })
  expect(landingOf(hit, path(true), teams)).toMatchObject({ place: 'in', winner_team_id: 'L' })
  expect(landingOf(hit, path(false), teams)).toBeNull()
  expect(landingOf(hit, { ...path(true), landing: null }, teams)).toBeNull()
})
