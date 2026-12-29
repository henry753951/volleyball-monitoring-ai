import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import {
  boxesAt,
  coverRect,
  projectBoxes,
  freePlace,
  playerTagPlace,
  overlayPlayers,
  steadyBoxes,
  trailAt,
} from './stageOverlay'

const half = 32_767.5
function chunk(start: number, balls: ([number, number] | null)[]) {
  return {
    startFrameIndex: BigInt(start),
    frameCount: balls.length,
    frameOffsets: balls.map((_, index) => index).concat(balls.length),
    trackIds: balls.map(() => 7),
    frameBboxes: balls.map(() => ({ x1: 0, y1: 0, x2: half, y2: half })),
    playerFlags: balls.map(() => 1),
    ballFramePositions: balls.map(ball => ({
      x: (ball?.[0] ?? 0) * 65_535,
      y: (ball?.[1] ?? 0) * 65_535,
    })),
    ballFlags: balls.map(ball => (ball ? 1 : 0)),
  } as unknown as AnalysisFrameChunk
}
const full = coverRect(1920, 1080)

describe('stage overlay', () => {
  it('follows a video that is cut to fill the stage', () => {
    expect(coverRect(1280, 720)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(coverRect(1440, 1080)).toEqual({ x: 0, y: -180, width: 1920, height: 1440 })
  })
  it('finds the boxes of a frame', () => {
    expect(boxesAt(chunk(10, [null, null]), 11, full)).toEqual([
      { trackId: 7, x: 0, y: 0, width: 960, height: 540 },
    ])
    expect(boxesAt(chunk(10, [null]), 9, full)).toEqual([])
  })
  it('draws the trail across two chunks and breaks it at a jump', () => {
    const first = chunk(0, [
      [0.1, 0.5],
      [0.11, 0.5],
    ])
    const second = chunk(2, [
      [0.12, 0.5],
      [0.8, 0.1],
    ])
    expect(trailAt([first, second], 2, full).map(part => part.length)).toEqual([3])
    expect(trailAt([first, second], 3, full).map(part => part.length)).toEqual([3, 1])
  })
  it('calms a trembling box but not one that moved away', () => {
    const box = { trackId: 1, x: 100, y: 100, width: 50, height: 100 }
    const before = new Map([[1, box]])
    expect(steadyBoxes(before, [{ ...box, x: 104 }], 0.5).get(1)?.x).toBe(102)
    expect(steadyBoxes(before, [{ ...box, x: 400 }], 0.5).get(1)?.x).toBe(400)
  })
  it('leaves out people in the stands', () => {
    const some = Object.assign(chunk(0, [null, null]), {
      playerFlags: [5, 5],
      courtPositions: [
        { x: 0.5, y: 1.3 },
        { x: 0.7, y: -2 },
      ],
    })
    expect(boxesAt(some, 0, full)).toHaveLength(1)
    expect(boxesAt(some, 1, full)).toHaveLength(0)
  })
  it('puts a tag above one that is in its place', () => {
    const taken = [{ x: 0, y: 100, width: 80 }]
    expect(freePlace({ x: 40, y: 110, width: 80 }, taken).y).toBe(61)
    expect(freePlace({ x: 90, y: 110, width: 80 }, taken).y).toBe(110)
  })
  it('gives a box to the two teams only', () => {
    const replay = {
      rally: { left_team: { id: 'B' }, right_team: { id: 'A' } },
      analysis: {
        tracks: [
          { track_id: 1, court_side: 'left', identity: null },
          {
            track_id: 2,
            court_side: 'left',
            identity: { roster_entry_id: 'p', jersey_number: '9', name: 'Lin' },
          },
          { track_id: 3, court_side: 'unknown', identity: null },
        ],
      },
    } as unknown as CoachRallyReplay
    const players = overlayPlayers(replay, 'A', new Map([['p', 'A']]))
    expect([...players]).toEqual([
      [1, { side: 'away', jersey: null, name: null, id: null }],
      [2, { side: 'home', jersey: '9', name: 'Lin', id: 'p' }],
    ])
  })
})

it('projects players and the entire trail through the same pan, without adding camera lag', () => {
  const cropped = { x: -960, y: -540, width: 3840, height: 2160 }
  const boxes = new Map([
    [7, { trackId: 7, x: 0.5, y: 0.5, width: 0.1, height: 0.2 }],
    [8, { trackId: 8, x: 0, y: 0, width: 0.1, height: 0.2 }],
  ])
  expect([...projectBoxes(boxes, cropped).values()]).toEqual([
    { trackId: 7, x: 960, y: 540, width: 384, height: 432 },
  ])
  expect(
    trailAt(
      [
        chunk(0, [
          [0.5, 0.5],
          [0.55, 0.5],
        ]),
      ],
      1,
      cropped,
    ),
  ).toEqual([
    [
      { frame: 0, x: 960, y: 540 },
      { frame: 1, x: 1152, y: 540 },
    ],
  ])
})

it('omits names detached by a crop or a tall obstruction', () => {
  const box = { trackId: 4, x: 900, y: 421, width: 72, height: 154 }
  expect(playerTagPlace(box, 244, [])).toMatchObject({ x: 814, y: 377 })
  expect(playerTagPlace({ ...box, y: -20 }, 244, [])).toBeNull()
  expect(playerTagPlace({ ...box, x: -66 }, 244, [])).toBeNull()
  expect(playerTagPlace(box, 244, [{ x: 700, y: 48, width: 450, height: 380 }])).toBeNull()
})
