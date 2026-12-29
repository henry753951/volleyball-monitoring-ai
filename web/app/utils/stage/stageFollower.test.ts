import { expect, it, vi } from 'vitest'
import type { StageTransport } from '~/lib/stage/stageLink'
import { createStageFollower } from './stageFollower'

const reel: StageTransport = {
  kind: 'reel',
  rallyId: 'one',
  part: 0,
  parts: 3,
  at: 0,
  duration: 4.6,
  paused: false,
  ended: false,
}
function monitor(initial = reel) {
  const sync = createStageFollower()
  const control = vi.fn()
  const followPart = vi.fn()
  const own = { ...initial }
  const player = { control, transport: () => own, followPart }
  const report = (value: Partial<StageTransport>) => sync.follow(player, { ...initial, ...value })
  return { own, control, followPart, report }
}

it('never seeks a running reel back or across impact when one device holds and the other plays', () => {
  const { own, control, report } = monitor()
  report({ at: 0.1 })
  own.at = 2.4
  report({ at: 2.4 })
  own.at = 3.5
  report({ at: 2.4 })
  report({ at: 2.55 })
  own.at = 2.4
  report({ at: 3.65 })
  expect(control).not.toHaveBeenCalled()
})

it('aligns a late join once and follows pause and deliberate paused scrubs', () => {
  const { own, control, report } = monitor()
  report({ at: 1.1 })
  report({ at: 1.3 })
  expect(control.mock.calls).toEqual([[{ action: 'seek', at: 1.1 }]])
  own.at = 2.9
  report({ at: 2.4, paused: true })
  own.paused = true
  report({ at: 2.4, paused: true })
  report({ at: 1.6, paused: true })
  own.at = 1.6
  report({ at: 1.6 })
  expect(control.mock.calls.slice(1)).toEqual([
    [{ action: 'toggle' }],
    [{ action: 'seek', at: 1.6 }],
    [{ action: 'toggle' }],
  ])
})

it('asks for the right part across rally IDs before applying time or pause', () => {
  const { own, followPart, control, report } = monitor()
  const target = { part: 2, rallyId: 'three', at: 1, paused: true }
  report(target)
  expect(followPart).toHaveBeenCalledWith(2)
  expect(control).not.toHaveBeenCalled()
  Object.assign(own, { part: 2, rallyId: 'three' })
  report(target)
  expect(control.mock.calls).toEqual([[{ action: 'seek', at: 1 }], [{ action: 'toggle' }]])
})

it('does not restart a completed rally when its highlight reports part zero at the end', () => {
  const { own, control, report } = monitor({ ...reel, kind: 'rally', parts: 2 })
  report({ part: 1, at: 3 })
  expect(control).toHaveBeenCalledWith({ action: 'next' })
  own.part = 1
  report({ part: 1, at: 3.4, paused: true })
  expect(control).toHaveBeenLastCalledWith({ action: 'toggle' })
  report({ part: 0, ended: true, at: 4.6 })
  expect(control).toHaveBeenLastCalledWith({ action: 'next' })
  expect(control).not.toHaveBeenCalledWith({ action: 'previous' })
})

it('resumes a deliberately repeated clip but does not toggle a waiting last frame into restart', () => {
  const { own, control, report } = monitor()
  Object.assign(own, { at: 4.6, ended: true, paused: true })
  report({ at: 4.55 })
  expect(control).not.toHaveBeenCalled()
  report({ at: 0.1 })
  expect(control.mock.calls).toEqual([[{ action: 'seek', at: 0.1 }], [{ action: 'toggle' }]])
})

it('resets a finished rally exactly once when the stage actually starts it over', () => {
  const { own, control, report } = monitor({ ...reel, kind: 'rally', parts: 2 })
  own.ended = true
  own.at = 4.6
  report({ ended: true, at: 4.6 })
  report({ at: 0.05 })
  own.ended = false
  own.at = 0.1
  report({ at: 0.25 })
  expect(control.mock.calls).toEqual([[{ action: 'restart' }]])
})

it('lets the local reel enter its own second pass even when the hit is near the start', () => {
  const { own, control, report } = monitor()
  own.at = 4.5
  report({ at: 4.5 })
  report({ at: 0.14 })
  expect(control).not.toHaveBeenCalled()
})
