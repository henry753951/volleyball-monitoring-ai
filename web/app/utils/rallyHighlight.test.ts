import { describe, it, expect } from 'vitest'
import type { MotionFrame, MotionPerson } from '~/utils/motionLayers'
import type { ReplayTouch } from '~/utils/replayTouches'
import { closeUpAt, highlightAt } from './stageCloseUp'
import { highlightWindow, pickRallyHighlight } from '~/utils/rallyHighlight'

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
describe('choosing a rally highlight', () => {
  it('prefers the last playable attack to a later block, even for track zero', () => {
    const touches = [hit(40, 'serve'), hit(140), hit(130), hit(150, 'block'), hit(180, 'set')]
    expect(pickRallyHighlight(touches, frames)).toMatchObject(hit(140))
    expect(
      pickRallyHighlight(
        touches.filter(t => t.group !== 'attack'),
        frames,
      ),
    ).toMatchObject(hit(150, 'block'))
  })
  it('does not confuse provider ids for assigned tracks or show an incomplete twin', () => {
    for (const person of [
      { ...player, id: 5, sourceId: 0 },
      { ...player, xyz: null },
      { ...player, xyz: [[1, 2, 3]] },
      { ...player, ground: null },
      { ...player, box: [0, 1, 0, 1] },
    ]) {
      const damaged = frames.slice()
      damaged[120] = frame(person)
      expect(pickRallyHighlight([hit(120)], damaged)).toBeNull()
    }
    expect(pickRallyHighlight([hit(80, 'serve'), hit(298, 'set')], frames)).toMatchObject(
      hit(80, 'serve'),
    )
    expect(pickRallyHighlight([hit(0, 'set'), { ...hit(0), trackId: null }], frames)).toBeNull()
  })
  it('only requires a continuous figure during the approach', () => {
    const damaged = frames.slice()
    damaged[136] = frame({ ...player, xyz: null })
    const selected = pickRallyHighlight([hit(120)], damaged)
    expect(selected?.bounds.end).toBeCloseTo(3.1)
    expect(highlightWindow(2, 5, selected?.bounds).end).toBe(selected?.bounds.end)
    damaged[111] = frame({ ...player, ground: null })
    expect(pickRallyHighlight([hit(120)], damaged)).toBeNull()
    expect(pickRallyHighlight([hit(70), hit(120)], damaged)?.frame).toBe(70)
  })
  it('seeks the resolved frame in the clip timeline even if the event anchor was earlier', () => {
    const times = frames.map((_, index) => String(index * 33333 + 12000))
    const selected = pickRallyHighlight([{ ...hit(120), seconds: 3.9 }], frames, 30, times)
    expect(selected?.seconds).toBeCloseTo(4.01196, 5)
    expect(selected?.bounds.start).toBeCloseTo(2.662, 3)
  })
  it('prefers an attack received on the next contact and never follows through it to the floor', () => {
    const selected = pickRallyHighlight([hit(80), hit(110, 'receive'), hit(180)], frames)
    expect(selected).toMatchObject({ hitFrame: 80, flightEndFrame: 110, landed: false })
    expect(selected?.bounds.end).toBeCloseTo(110 / 60 + 0.5)
    const reel = pickRallyHighlight(
      [hit(80), hit(110, 'receive'), hit(180)],
      frames,
      60,
      undefined,
      h => h.frame === 80,
    )
    expect(reel?.flightEndFrame).toBe(110)
  })
  it('shows an observed descent and at least half a second of film after landing', () => {
    const flight = frames.slice()
    for (let i = 120; i <= 150; i++) flight[i] = { ...frame(), ball: [9, 4, 3.2 - (i - 120) / 10] }
    const selected = pickRallyHighlight([hit(120)], flight)
    expect(selected).toMatchObject({ hitFrame: 120, flightEndFrame: 150, landed: true })
    expect(selected?.bounds.end).toBeGreaterThanOrEqual(3)
    // A genuine touch before the low observation ends this flight instead.
    expect(pickRallyHighlight([hit(120), hit(141, 'block')], flight)).toMatchObject({
      hitFrame: 120,
      flightEndFrame: 141,
      landed: false,
    })
    flight.fill(frame(), 125, 140)
    const missing = pickRallyHighlight([hit(120)], flight)
    expect(missing?.landed).toBeUndefined()
    expect(missing?.flightEndFrame).toBeUndefined()
  })
  it('clips both ends to the rally', () => {
    expect(highlightWindow(0, 7)).toEqual({ start: 0, end: 1.1 })
    expect(highlightWindow(4.1, 5).end).toBe(5)
  })
})

it('keeps both sides in the same replay and follows the deflection to the next real touch', () => {
  const attack = { ...hit(120), side: 'left' as const }
  const block = { ...hit(124, 'block'), trackId: 21, side: 'right' as const }
  const receive = hit(164, 'receive')
  const chosen = pickRallyHighlight(
    [attack, block, receive],
    frames,
    60,
    undefined,
    t => t === attack,
  )!
  expect(chosen).toMatchObject({
    hitFrame: 120,
    trackId: 0,
    block: { frame: 124, trackId: 21 },
    flightEndFrame: 164,
    landed: false,
  })
  expect(chosen.bounds.end).toBeCloseTo(164 / 60 + 0.5)
  expect(highlightAt(chosen, 0.5, 0.8).block).toEqual(chosen.block)
  expect(closeUpAt(chosen, 2.2, 0, 3.5)?.block).toEqual(chosen.block)
  for (const other of [
    { ...block, side: attack.side },
    { ...block, trackId: 0 },
    { ...block, frame: 160 },
  ])
    expect(pickRallyHighlight([attack, other, receive], frames)?.block).toBeUndefined()
})
it('waits for the floor after a deflection without inventing an extra player', () => {
  const flight = frames.slice()
  for (let i = 120; i <= 155; i++) flight[i] = { ...frame(), ball: [9, 4, 3.7 - (i - 120) / 10] }
  const selected = pickRallyHighlight([hit(120), { ...hit(124, 'block'), trackId: null }], flight)
  expect(selected).toMatchObject({
    hitFrame: 120,
    flightEndFrame: 155,
    landed: true,
    block: { frame: 124, trackId: null },
  })
})
