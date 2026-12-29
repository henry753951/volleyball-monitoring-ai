import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const create = vi.hoisted(() => vi.fn())
vi.mock('~/lib/media/mediaSourceClient', () => ({ createMediaSourceClient: () => ({ create }) }))
const { useUpload, useUploads } = await import('./useUploads')

const film = new File(['12345'], 'match.mp4', { type: 'video/mp4' })
const { send, cancel, retry, forget } = useUploads()
const asksBeforeLeaving = () =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

beforeEach(() => {
  vi.useFakeTimers()
  create.mockReset()
})
afterEach(() => {
  forget('m')
  vi.useRealTimers()
})

it('follows a film until the server has it, and asks before the tab is closed', async () => {
  let done!: () => void
  create.mockImplementation(async (_match, _source, { onProgress }) => {
    onProgress(1, 5)
    vi.advanceTimersByTime(2_000)
    onProgress(3, 5)
    await new Promise<void>(resolve => (done = resolve))
  })
  const upload = useUpload('m')
  const sending = send('m', film)
  expect(upload.value).toMatchObject({ state: 'sending', sent: 3, total: 5, secondsLeft: 2 })
  expect(asksBeforeLeaving()).toBe(true)
  done()
  await sending
  expect(upload.value?.state).toBe('received')
  expect(asksBeforeLeaving()).toBe(false)
})

it('keeps the film, so that a failed upload can be tried again', async () => {
  create.mockRejectedValueOnce(new Error('連線中斷，影片沒有傳完。'))
  await send('m', film)
  expect(useUpload('m').value).toMatchObject({ state: 'failed', error: '連線中斷，影片沒有傳完。' })
  create.mockResolvedValueOnce(null)
  await retry('m')
  expect(useUpload('m').value?.state).toBe('received')
  expect(create.mock.calls[1]?.[1].file).toBe(film)
})

it('can be cancelled', async () => {
  create.mockImplementation(
    (_match, _source, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
      ),
  )
  const sending = send('m', film)
  cancel('m')
  await sending
  expect(useUpload('m').value).toMatchObject({ state: 'stopped', error: null })
})
