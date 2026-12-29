import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { joinPieces, requestBytes } from './netRequest'

const health = () => ({ noteAnswer: vi.fn(), noteFailure: vi.fn() })
const bytes = (text: string) => new TextEncoder().encode(text)

/** A body that is fed by the test. */
function body() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value
    },
  })
  return {
    stream,
    push: (text: string) => controller.enqueue(bytes(text)),
    end: () => controller.close(),
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('requestBytes', () => {
  it('lets a slow answer finish as long as it moves', async () => {
    const line = body()
    const note = health()
    const request = requestBytes(
      '/x',
      {},
      { health: note, stallMs: 1_000, fetchImpl: async () => new Response(line.stream) },
    )
    for (const part of ['a', 'b', 'c', 'd']) {
      await vi.advanceTimersByTimeAsync(900)
      line.push(part)
    }
    line.end()
    const { pieces } = await request
    expect(new TextDecoder().decode(joinPieces(pieces))).toBe('abcd')
    expect(note.noteAnswer).toHaveBeenCalledTimes(1)
    expect(note.noteFailure).not.toHaveBeenCalled()
  })

  it('gives up when the pieces stop, and cancels the request', async () => {
    const line = body()
    const note = health()
    let signal: AbortSignal | null | undefined
    const request = requestBytes(
      '/x',
      {},
      {
        health: note,
        stallMs: 1_000,
        fetchImpl: async (_url, init) => {
          signal = init?.signal
          return new Response(line.stream)
        },
      },
    )
    const result = expect(request).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: '連線太慢，請再試一次。',
    })
    line.push('a')
    await vi.advanceTimersByTimeAsync(1_100)
    await result
    expect(signal?.aborted).toBe(true)
    expect(note.noteFailure).toHaveBeenCalledTimes(1)
  })

  it('gives up on a line that never answers', async () => {
    const request = requestBytes(
      '/x',
      {},
      { health: health(), answerMs: 5_000, fetchImpl: () => new Promise(() => undefined) },
    )
    const result = expect(request).rejects.toMatchObject({ code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(5_000)
    await result
  })

  it('waits without a limit when told to', async () => {
    let answer!: (value: Response) => void
    const request = requestBytes(
      '/x',
      {},
      {
        health: health(),
        answerMs: 0,
        fetchImpl: () =>
          new Promise(resolve => {
            answer = resolve
          }),
      },
    )
    await vi.advanceTimersByTimeAsync(600_000)
    answer(new Response('done'))
    expect((await request).response.ok).toBe(true)
  })

  it('names a refused connection in Chinese and keeps the cause', async () => {
    const cause = new TypeError('Load failed')
    await expect(
      requestBytes('/x', {}, { health: health(), fetchImpl: () => Promise.reject(cause) }),
    ).rejects.toMatchObject({ code: 'NETWORK', message: '沒有連線，請稍後再試。', cause })
  })

  it('does not count a request the page itself cancelled', async () => {
    const note = health()
    const controller = new AbortController()
    const request = requestBytes(
      '/x',
      { signal: controller.signal },
      { health: note, fetchImpl: () => new Promise(() => undefined) },
    )
    controller.abort()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(note.noteFailure).not.toHaveBeenCalled()
  })

  it('counts a refusal as a working line, and a broken server as a failure', async () => {
    const note = health()
    const refuse = new Error('refused')
    const ask = (status: number) =>
      requestBytes(
        '/x',
        {},
        {
          health: note,
          fetchImpl: async () => new Response('', { status }),
          onResponse() {
            throw refuse
          },
        },
      )
    await expect(ask(404)).rejects.toBe(refuse)
    expect(note.noteAnswer).toHaveBeenCalledTimes(1)
    await expect(ask(502)).rejects.toBe(refuse)
    expect(note.noteFailure).toHaveBeenCalledTimes(1)
  })
})
