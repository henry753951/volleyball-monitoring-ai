import { describe, expect, it } from 'vitest'
import { courtAt, type CourtLines } from '../src/services/court-lines.js'
import { LOOK_AGAIN_US, LOOK_US, nextLook, withSeen } from '../src/services/hall-court.js'

const court = [0.0364, -0.01806, 0.1761, 0.00068, -0.01216, 0.6805, 0.00119, -0.03507, 1]
const moved = court.map((item, index) => (index === 2 ? item + 0.05 : item))
const none: CourtLines = { mode: 'auto', locks: [], seen: [] }

describe('the court of a still camera', () => {
  it('is asked for once there are some minutes, and again now and then', () => {
    expect(nextLook(null, LOOK_US - 1n)).toBeNull()
    expect(nextLook(null, LOOK_US)).toEqual({ from: 0n, to: LOOK_US })
    const last = { from: 0n, to: LOOK_US }
    // Nothing found: the next minutes may show more of the floor.
    expect(nextLook({ ...last, found: false }, 2n * LOOK_US)).toEqual({
      from: LOOK_US,
      to: 2n * LOOK_US,
    })
    expect(nextLook({ ...last, found: true }, 2n * LOOK_US)).toBeNull()
    expect(nextLook({ ...last, found: true }, 2n * LOOK_US + LOOK_AGAIN_US)?.from).toBe(
      LOOK_US + LOOK_AGAIN_US,
    )
  })

  it('holds from the beginning until the camera is moved', () => {
    const first = withSeen(none, court, 'one', 0n)!
    expect(courtAt(first, 'one', 5n)).toEqual(court)
    expect(courtAt(first, 'two', 5n)).toBeNull()
    expect(withSeen(first, court, 'one', 900n)).toBeNull()
    const second = withSeen(first, moved, 'one', 900n)!
    expect(courtAt(second, 'one', 899n)).toEqual(court)
    expect(courtAt(second, 'one', 900n)).toEqual(moved)
  })

  it('gives way to what a person locked', () => {
    const lines: CourtLines = {
      ...withSeen(none, court, 'one', 0n)!,
      mode: 'locked',
      locks: [{ captureSessionId: null, fromUs: '0', courtToImage: moved }],
    }
    expect(courtAt(lines, 'one', 5n)).toEqual(moved)
  })
})
