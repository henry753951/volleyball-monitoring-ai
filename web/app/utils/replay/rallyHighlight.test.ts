import { describe, it, expect } from 'vitest'
import type { MotionFrame, MotionPerson } from '~/utils/replay/motionLayers'
import type { ReplayTouch } from '~/utils/replay/replayTouches'
import { pickRallyHighlight, withHitters } from '~/utils/replay/rallyHighlight'

const player: MotionPerson = {
  id: 0,
  sourceId: 5,
  box: [2, 3, 7, 10],
  ground: [3, 5, 0],
  xyz: Array.from({ length: 17 }, () => [1, 2, 3]),
  uv: [],
  foot: null,
  height: null,
  airborne: false,
  action: '',
  body: '',
  detail: '',
  skill: '',
  prob: 1,
}
function hit(frame: number, group: ReplayTouch['group'] = 'attack'): ReplayTouch {
  return {
    frame,
    seconds: frame / 60,
    group,
    trackId: 0,
    id: String(frame),
    index: 1,
    label: '',
    person: null,
    landing: false,
    result: null,
    side: null,
    ball: null,
    kmh: null,
  }
}
const frame = (person = player): MotionFrame => ({
  people: [person],
  ball: null,
  phase: null,
  group: null,
})
const frames = Array.from({ length: 300 }, () => frame())
const falling = (from: number, to: number, high = 3.2) => {
  const flight = frames.slice()
  for (let i = from; i <= to; i++)
    flight[i] = { ...frame(), ball: [9, 4, high - ((high - 0.2) * (i - from)) / (to - from)] }
  return flight
}
const winner = (touch: ReplayTouch) => (other: ReplayTouch) => other === touch

describe('choosing a rally highlight', () => {
  it('prefers an attack to other hits, even for track zero', () => {
    const touches = [hit(40, 'serve'), hit(140), hit(180, 'set'), hit(220, 'block')]
    expect(pickRallyHighlight(touches, frames)).toMatchObject({ trackId: 0, hitFrame: 140 })
    expect(pickRallyHighlight([hit(220, 'set')], frames)).toBeNull()
    expect(pickRallyHighlight(touches, frames, 60, undefined, () => false)).toBeNull()
  })
  it('builds no twin from incomplete figures, but keeps the highlight on the footage', () => {
    for (const person of [
      { ...player, id: 5, sourceId: 0 },
      { ...player, xyz: null },
      { ...player, xyz: [[1, 2, 3]] },
      { ...player, ground: null },
      { ...player, box: [0, 1, 0, 1] },
    ]) {
      const damaged = frames.slice()
      damaged[120] = frame(person)
      expect(pickRallyHighlight([hit(120)], damaged)).toMatchObject({ hitFrame: 120, twin: false })
    }
    expect(pickRallyHighlight([{ ...hit(120), trackId: null }], frames)?.twin).toBe(false)
  })
  it('bridges gaps of up to a tenth of a second', () => {
    const holed = (length: number) => {
      const damaged = frames.slice()
      damaged.fill(frame({ ...player, xyz: null }), 111, 111 + length)
      return pickRallyHighlight([hit(120)], damaged)?.twin
    }
    expect(holed(1)).toBe(true)
    expect(holed(6)).toBe(true)
    expect(holed(7)).toBe(false)
    // Long before the twin takes over nobody needs the figure.
    const early = frames.slice()
    early.fill(frame({ ...player, xyz: null }), 0, 100)
    expect(pickRallyHighlight([hit(120)], early)?.twin).toBe(true)
  })
  it('seeks the resolved frame in the clip timeline even if the event anchor was earlier', () => {
    const times = frames.map((_, index) => String(index * 33333 + 12000))
    const selected = pickRallyHighlight([{ ...hit(120), seconds: 3.9 }], frames, 30, times)
    expect(selected?.seconds).toBeCloseTo(4.01196, 5)
    expect(selected?.script.start).toBeCloseTo(3.012, 3)
  })
  it('starts at the set', () => {
    const selected = pickRallyHighlight([hit(60, 'set'), hit(140)], frames)
    expect(selected?.script.start).toBeCloseTo(1 - 0.2)
  })
})

describe('the end of a highlight', () => {
  it('follows the ball past the failed dig until it is on the floor', () => {
    const flight = falling(110, 150)
    const selected = pickRallyHighlight([hit(80), hit(110, 'receive')], flight)
    expect(selected).toMatchObject({ hitFrame: 80, landed: true })
    expect(selected?.script.dead).toBeCloseTo((selected?.flightEndFrame ?? 0) / 60)
    expect(selected?.script.dead).toBeGreaterThan(2.4)
    expect(selected?.script.end).toBeCloseTo(selected!.script.dead + 1.2)
  })
  it('takes the landing of the analysis when the ball was not seen on the floor', () => {
    const landing = { ...hit(170, 'other'), landing: true, trackId: null }
    const selected = pickRallyHighlight([hit(80), hit(110, 'receive'), landing], frames)
    expect(selected).toMatchObject({ flightEndFrame: 170, landed: false })
    expect(selected?.script.dead).toBeCloseTo(170 / 60)
  })
  it('gives the ball time to fall when nothing else is known, inside the film', () => {
    expect(pickRallyHighlight([hit(80)], frames)?.script.dead).toBeCloseTo(80 / 60 + 1.4)
    const late = pickRallyHighlight([hit(270)], frames)
    expect(late?.script.end).toBeCloseTo(299 / 60)
  })
  it('knows the floor behind a hole in the track, but does not mark a spot there', () => {
    const flight = falling(80, 140)
    flight.fill(frame(), 100, 139)
    const selected = pickRallyHighlight([hit(80)], flight)
    expect(selected?.script.dead).toBeGreaterThan(2.3)
    expect(selected?.landed).toBe(false)
  })
})

describe('a spike and its block', () => {
  const attack = { ...hit(120), side: 'left' as const }
  const block = { ...hit(124, 'block'), trackId: 21, side: 'right' as const }
  const receive = hit(164, 'receive')
  const all = [attack, block, receive]
  it('are one move, whoever wins the point; only the deciding contact is held', () => {
    const spiked = pickRallyHighlight(all, frames, 60, undefined, winner(attack))
    const blocked = pickRallyHighlight(all, frames, 60, undefined, winner(block))
    for (const chosen of [spiked, blocked])
      expect(chosen).toMatchObject({
        hitFrame: 120,
        trackId: 0,
        block: { frame: 124, trackId: 21 },
      })
    expect(spiked?.script.decide).toBe(2)
    expect(spiked?.freezeAt).toBeCloseTo(120.25 / 60)
    expect(blocked?.script.decide).toBeCloseTo(124 / 60)
    expect(blocked?.freezeAt).toBeCloseTo(124.25 / 60)
  })
  it('stay apart on the same side, by the same player or too long after each other', () => {
    for (const other of [
      { ...block, side: attack.side },
      { ...block, trackId: 0 },
      { ...block, frame: 160 },
    ]) {
      const touches = [attack, other, receive]
      const chosen = pickRallyHighlight(touches, frames, 60, undefined, winner(attack))
      expect(chosen?.block).toBeUndefined()
      // A block without its spike is told by itself.
      const alone = pickRallyHighlight(touches, frames, 60, undefined, winner(other))
      expect(alone).toMatchObject({ hitFrame: other.frame, trackId: other.trackId })
    }
  })
})

it('finds whoever had a hand at the ball, also when nobody was named or the wrong one was', () => {
  const at = (id: number, x: number) => ({
    ...player,
    id,
    box: [x - 40, 300, x + 40, 500],
    uv: Array.from({ length: 17 }, () => [x, 320]),
  })
  const frames = Array.from({ length: 100 }, () => ({
    ...frame(),
    people: [at(1, 400), at(2, 900)],
  }))
  const touch = { ...hit(50), ball: { x: 0.2, y: 0.3 } }
  const picture = { width: 1920, height: 1080 }
  const found = (value: typeof touch) => withHitters([value], frames, picture)[0]!.trackId
  expect(found({ ...touch, trackId: null })).toBe(1)
  expect(found({ ...touch, trackId: 2 })).toBe(1)
  expect(found({ ...touch, trackId: 1 })).toBe(1)
  // The hands across the net may be closer, but the point was won from this side.
  const sides = frames.map(item => ({
    ...item,
    people: item.people.map(p => ({ ...p, ground: [p.id === 1 ? 12 : 6, 4, 0], box: [...p.box] })),
  }))
  const wide = { ...touch, trackId: null, ball: { x: 0.24, y: 0.3 } }
  expect(withHitters([wide], sides, picture, () => 'right')[0]!.trackId).toBe(1)
  expect(withHitters([wide], sides, picture, () => 'left')[0]!.trackId).toBeNull()
  // Nobody near the ball: what the analysis said stays.
  expect(found({ ...touch, trackId: 2, ball: { x: 0.9, y: 0.9 } })).toBe(2)
  expect(
    withHitters([{ ...touch, trackId: null, ball: null }], frames, picture)[0]!.trackId,
  ).toBeNull()
})
