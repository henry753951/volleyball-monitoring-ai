import { effectScope, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { useHitEditor } from './useHitEditor'

const event = (id: string, frame: number, trackId: number) => ({
  key_point_id: id,
  quality_flags: [],
  anchor_origin: 'ai_detected',
  sequence_index: frame,
  anchor_frame_index: String(frame),
  resolved_frame_index: null,
  anchor_time_us: '0',
  actors: [{ track_id: trackId, action: { label: 'Spiking' } }],
  ball_event: null,
})
const replay = {
  rally: { id: 'r', left_team: { id: 'L' }, right_team: { id: 'R' } },
  analysis: {
    id: 'run',
    review_revision: '4',
    tracks: [1, 2].map(id => ({
      track_id: id,
      court_side: 'left',
      first_frame_index: '0',
      last_frame_index: '100',
      identity: null,
    })),
    contact_events: [event('a', 10, 1), event('b', 50, 1)],
  },
} as unknown as CoachRallyReplay

function editor(shown = shallowRef<CoachRallyReplay | null>(replay)) {
  const coach = {
    setHitKind: vi.fn().mockResolvedValue(undefined),
    assignTrackIdentity: vi.fn().mockResolvedValue({}),
    clearTrackIdentity: vi.fn().mockResolvedValue({}),
  }
  const notify = vi.fn()
  const scope = effectScope()
  const made = scope.run(() =>
    useHitEditor({
      coach: coach as never,
      replay: shown,
      refresh: vi.fn().mockResolvedValue(undefined),
      seekFrame: vi.fn(),
      notify,
    }),
  )!
  return { ...made, coach, notify }
}
const operations = () =>
  vi.mocked(fetch).mock.calls.map(call => JSON.parse(String(call[1]?.body)).operations)
const place = { x: 0, y: 0 }

beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })))
afterEach(() => vi.unstubAllGlobals())

describe('one-step changes of a hit', () => {
  it('keeps a new hit whose kind could not be saved, and only asks for the kind again', async () => {
    vi.useFakeTimers()
    const it = editor()
    it.coach.setHitKind.mockRejectedValue(new Error('offline'))
    const added = it.add(30, 'spike', 1)
    await vi.advanceTimersByTimeAsync(5_000)
    vi.useRealTimers()
    expect(await added).toBeTruthy()
    expect(operations()).toHaveLength(1)
    expect(it.coach.setHitKind).toHaveBeenCalledTimes(3)
    expect(it.notify).toHaveBeenCalledWith(expect.objectContaining({ level: 'error' }))
    // It can still be taken back.
    expect(it.lastStep.value).toBe('新增殺球')
  })
  it('saves a kind at once and takes it back', async () => {
    const it = editor()
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.setKind('block')
    expect(it.coach.setHitKind).toHaveBeenCalledWith({
      analysisRunId: 'run',
      contactId: 'a',
      kind: 'block',
    })
    await it.undo()
    expect(it.coach.setHitKind).toHaveBeenLastCalledWith({
      analysisRunId: 'run',
      contactId: 'a',
      kind: null,
    })
    expect(it.lastStep.value).toBeNull()
  })

  it('keeps the kind when somebody else is pointed at as the hitter', async () => {
    const it = editor()
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.pointAt(2)
    expect(it.coach.setHitKind).toHaveBeenCalledWith(expect.objectContaining({ kind: 'spike' }))
    expect(operations()).toEqual([[{ op: 'set_contact_actor', key_point_id: 'a', track_id: 2 }]])
    await it.choosePlayer('p9')
    expect(it.coach.assignTrackIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ trackId: 2, rosterEntryId: 'p9' }),
    )
  })

  it('adds and deletes, and offers to take a deletion back', async () => {
    const it = editor()
    it.open({ about: 'person', trackId: 2, ...place })
    const added = await it.add(30, 'set', 2)
    expect(operations()[0]).toMatchObject([{ op: 'add_contact', frame_index: '30', track_id: 2 }])
    expect(added).toEqual(expect.any(String))
    it.open({ about: 'hit', hitId: 'b', ...place })
    await it.remove()
    expect(it.notify).toHaveBeenLastCalledWith(expect.objectContaining({ undo: true }))
    await it.undo()
    expect(operations().at(-1)).toEqual([{ op: 'restore_contact', contact_id: 'b' }])
  })

  it('never moves a hit past its neighbour', async () => {
    const it = editor()
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.moveTo(50)
    expect(fetch).not.toHaveBeenCalled()
    await it.moveTo(11)
    expect(operations()[0]).toMatchObject([
      { op: 'set_contact_time', frame_index: '11' },
      { op: 'set_contact_actor', track_id: 1 },
    ])
  })

  it('says so and forgets the step when saving fails', async () => {
    const it = editor()
    it.coach.setHitKind.mockRejectedValue(new Error('no'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.setKind('set')
    expect(it.notify).toHaveBeenCalledWith(expect.objectContaining({ level: 'error' }))
    expect(it.lastStep.value).toBeNull()
  })

  it('closes when its rally or its hit is gone, and forgets the steps in another rally only', async () => {
    const shown = shallowRef<CoachRallyReplay | null>(replay)
    const it = editor(shown)
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.setKind('block')
    shown.value = null
    expect(it.target.value).toBeNull()
    shown.value = replay
    expect(it.lastStep.value).not.toBeNull()
    it.open({ about: 'hit', hitId: 'a', ...place })
    shown.value = {
      ...replay,
      analysis: { ...replay.analysis!, contact_events: replay.analysis!.contact_events.slice(1) },
    }
    expect(it.target.value).toBeNull()
    shown.value = null
    shown.value = { ...replay, rally: { ...replay.rally, id: 'other' } }
    expect(it.lastStep.value).toBeNull()
  })

  it('saves in the rally it was made in, even when another one is opened meanwhile', async () => {
    const shown = shallowRef<CoachRallyReplay | null>(replay)
    const it = editor(shown)
    it.open({ about: 'hit', hitId: 'a', ...place })
    const saved = it.remove()
    shown.value = {
      ...replay,
      rally: { ...replay.rally, id: 'other' },
      analysis: { ...replay.analysis!, id: 'other-run' },
    }
    await saved
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain('/run/')
    expect(it.lastStep.value).toBeNull()
  })

  it('takes the last of several quick presses, also when it goes back to what was there', async () => {
    const shown = shallowRef<CoachRallyReplay | null>(replay)
    const it = editor(shown)
    // The server answers with what was saved last.
    it.coach.setHitKind.mockImplementation(async (input: { kind: string }) => {
      const events = replay.analysis!.contact_events.map(item =>
        item.key_point_id === 'a'
          ? { ...item, ball_event: { semantic_source: 'human_review', kind: input.kind } }
          : item,
      )
      shown.value = {
        ...replay,
        analysis: { ...replay.analysis!, contact_events: events },
      } as never
    })
    it.open({ about: 'hit', hitId: 'a', ...place })
    await it.setKind('spike')
    await Promise.all([it.setKind('set'), it.setKind('spike')])
    expect(it.coach.setHitKind.mock.calls.map(call => call[0].kind)).toEqual([
      'spike',
      'set',
      'spike',
    ])
  })
})
