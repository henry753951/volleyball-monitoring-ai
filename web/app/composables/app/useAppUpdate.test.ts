import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppUpdate } from './useAppUpdate'

class Worker extends EventTarget {
  state = 'installed'
  postMessage = vi.fn()
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}
function setup(waiting: Worker | null) {
  const container = Object.assign(new EventTarget(), {
    getRegistration: async () => ({ waiting }) as unknown as ServiceWorkerRegistration,
  })
  const reload = vi.fn()
  return { container, reload, ...useAppUpdate(() => container as never, reload) }
}
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('loads the page again when the old version did not control it', async () => {
  const worker = new Worker()
  const { update, updating, reload } = setup(worker)
  await update()
  expect(updating.value).toBe(true)
  expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  worker.become('activating')
  expect(reload).not.toHaveBeenCalled()
  worker.become('activated')
  await vi.runAllTimersAsync()
  expect(reload).toHaveBeenCalledTimes(1)
})

it('loads it once when the new version takes over', async () => {
  const worker = new Worker()
  const { container, update, reload } = setup(worker)
  await update()
  container.dispatchEvent(new Event('controllerchange'))
  worker.become('activated')
  await vi.runAllTimersAsync()
  expect(reload).toHaveBeenCalledTimes(1)
})

it('never leaves the button without an effect', async () => {
  const taken = setup(null)
  await taken.update()
  expect(taken.reload).toHaveBeenCalledTimes(1)
  const stuck = setup(new Worker())
  await stuck.update()
  await stuck.update()
  expect(stuck.reload).not.toHaveBeenCalled()
  await vi.runAllTimersAsync()
  expect(stuck.reload).toHaveBeenCalledTimes(1)
})
