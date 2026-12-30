import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { CourtSettings } from '~/lib/coach/coachDomain'
import { project } from '~/utils/court/courtFit'
import { useCourtEditor } from './useCourtEditor'

const court = [0.0364, -0.01806, 0.1761, 0.00068, -0.01216, 0.6805, 0.00119, -0.03507, 1]
const corner = (x: number, y: number) => project(court, { x, y })!
const moment = { captureSessionId: 'capture', atUs: '500' }
const none: CourtSettings = { mode: 'auto', locks: [], outdated: 0, working: 0, analysed: [] }

function editor(settings = none, answers: unknown[] = [{ state: 'none', courtToImage: null }]) {
  const coach = {
    courtLines: vi.fn().mockResolvedValue(settings),
    setCourtLines: vi.fn(async (input: { mode: 'auto' | 'locked' }) => ({
      ...settings,
      mode: input.mode,
    })),
    findCourtLines: vi.fn().mockResolvedValue('job'),
    courtSearch: vi.fn(async () => answers.shift() as never),
    rerunCourtLines: vi.fn().mockResolvedValue(settings),
  }
  const made = effectScope().run(() =>
    useCourtEditor({
      matchId: 'match',
      coach,
      aspect: () => 16 / 9,
      moment: () => moment,
      notify: vi.fn(),
    }),
  )!
  return { ...made, coach }
}

describe('locking the court of a match', () => {
  it('starts with what the model finds, and locks it', async () => {
    const it = editor(none, [{ state: 'found', courtToImage: court }])
    await it.start()
    await it.lockMode()
    expect(it.coach.findCourtLines).toHaveBeenCalledWith({ matchId: 'match', ...moment })
    expect(it.handles.value.filter(item => item.pinned)).toHaveLength(4)
    await it.lock()
    const sent = it.coach.setCourtLines.mock.calls[0]![0] as unknown as { courtToImage: number[] }
    sent.courtToImage.forEach((item, index) => expect(item).toBeCloseTo(court[index]!, 5))
    expect(it.changed.value).toBe(false)
  })

  it('asks for the corners by name when the model finds nothing, in any order', async () => {
    const it = editor()
    await it.start()
    await it.lockMode()
    expect(it.notFound.value).toBe(true)
    expect(it.target.value?.name).toBe('左上角')
    for (const [x, y] of [
      [18, 9],
      [0, 0],
      [18, 0],
      [0, 9],
    ] as const)
      it.place(corner(x, y))
    expect(it.target.value).toBeNull()
    expect(it.problem.value).toBeNull()
    it.matrix.value!.forEach((item, index) => expect(item).toBeCloseTo(court[index]!, 5))
  })

  it('locks four points of any shape', async () => {
    const it = editor(none, [{ state: 'none', courtToImage: null }])
    await it.start()
    for (const at of [
      { x: 0.45, y: 0.2 },
      { x: 0.55, y: 0.2 },
      { x: 0.56, y: 0.95 },
      { x: 0.44, y: 0.95 },
    ])
      it.place(at)
    expect(it.problem.value).toBeNull()
    expect(it.matrix.value).not.toBeNull()
  })

  it('takes a whole drag back in one step', async () => {
    const it = editor(none, [{ state: 'found', courtToImage: court }])
    await it.start()
    await it.lockMode()
    const before = it.matrix.value
    const key = it.handles.value.find(item => item.pinned)!.key
    for (const x of [0.2, 0.21, 0.22]) it.move(key, { x, y: 0.7 })
    it.settle()
    expect(it.matrix.value).not.toEqual(before)
    it.undo()
    expect(it.matrix.value).toEqual(before)
  })

  it('opens with the lock that holds at this moment, and goes back to the model', async () => {
    const other = court.map((item, index) => (index === 2 ? 0.2 : item))
    const it = editor({
      ...none,
      mode: 'locked',
      locks: [
        { captureSessionId: null, fromUs: '0', courtToImage: court },
        { captureSessionId: 'capture', fromUs: '400', courtToImage: other },
      ],
    })
    await it.start()
    it.matrix.value!.forEach((item, index) => expect(item).toBeCloseTo(other[index]!, 5))
    await it.automatic()
    expect(it.coach.setCourtLines).toHaveBeenCalledWith({ matchId: 'match', mode: 'auto' })
    expect(it.plan.value).toBeNull()
  })

  it('takes a court that holds for a part to the whole match, and analyses the rest again', async () => {
    const other = court.map((item, index) => (index === 2 ? 0.2 : item))
    const it = editor({
      ...none,
      mode: 'locked',
      locks: [
        { captureSessionId: null, fromUs: '0', courtToImage: court },
        { captureSessionId: 'capture', fromUs: '400', courtToImage: other },
      ],
      analysed: ['100', '400', '900'].map(atUs => ({ captureSessionId: 'capture', atUs })),
    })
    await it.start()
    expect(it.partly.value).toBe(true)
    expect(it.effect(null).rallies).toBe(3)
    expect(it.effect({ captureSessionId: 'capture', atUs: '400' }).rallies).toBe(2)
    await it.everywhere()
    expect(it.coach.setCourtLines).toHaveBeenCalledWith({
      matchId: 'match',
      mode: 'locked',
      courtToImage: other,
    })
    expect(it.coach.rerunCourtLines).toHaveBeenCalledOnce()
  })

  it('analyses once more what was in the works when the court was changed', async () => {
    vi.useFakeTimers()
    const it = editor({ ...none, working: 2 }, [{ state: 'found', courtToImage: court }])
    await it.start()
    await it.lockMode()
    await it.lock()
    expect(it.coach.rerunCourtLines).toHaveBeenCalledTimes(1)
    it.coach.courtLines.mockResolvedValue({ ...none, outdated: 2 })
    it.coach.rerunCourtLines.mockResolvedValue({ ...none, working: 2 })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(it.coach.rerunCourtLines).toHaveBeenCalledTimes(2)
    // Those that cannot be analysed again are not tried for ever.
    await vi.advanceTimersByTimeAsync(40_000)
    expect(it.coach.rerunCourtLines).toHaveBeenCalledTimes(2)
    it.close()
    vi.useRealTimers()
  })
})
