import { netHealth, type NetHealth } from './netHealth'

export type ConnectionProblem = 'NETWORK' | 'TIMEOUT' | 'SERVER'

const PROBLEM_TEXT: Record<ConnectionProblem, string> = {
  NETWORK: '沒有連線，請稍後再試。',
  TIMEOUT: '連線太慢，請再試一次。',
  SERVER: '伺服器暫時沒有回應，請稍後再試。',
}

/** The line or the server failed, not the question. */
export class ConnectionError extends Error {
  constructor(
    readonly code: ConnectionProblem,
    options?: { cause?: unknown },
  ) {
    super(PROBLEM_TEXT[code], options)
    this.name = 'ConnectionError'
  }
}

export interface RequestBytesOptions {
  fetchImpl?: typeof fetch
  health?: Pick<NetHealth, 'noteAnswer' | 'noteFailure'>
  /** Longest wait for the first byte; the server may still be working. 0 = no limit. */
  answerMs?: number
  /** Longest pause between two pieces. A slow line that keeps moving is left alone. 0 = no limit. */
  stallMs?: number
  /** Longest time for everything. 0 = no limit. */
  totalMs?: number
  /** May throw to refuse the answer before its body is read. */
  onResponse?: (response: Response) => void
  /** Receives each piece as it arrives; without it the pieces are collected. */
  onPiece?: (piece: Uint8Array) => void
}

export interface RequestBytesResult {
  response: Response
  pieces: Uint8Array[]
}

/** `fetch` for reads, with limits that follow progress, and failures counted for the network state. */
export async function requestBytes(
  url: string | URL,
  init: RequestInit = {},
  options: RequestBytesOptions = {},
): Promise<RequestBytesResult> {
  const { answerMs = 20_000, stallMs = 12_000, totalMs = 0 } = options
  const health = options.health ?? netHealth
  const controller = new AbortController()
  const outer = init.signal
  let stop!: (cause: unknown) => void
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = cause => {
      reject(cause)
      controller.abort()
    }
  })
  stopped.catch(() => undefined)
  const leave = () => stop(new DOMException('Aborted', 'AbortError'))
  if (outer?.aborted) leave()
  outer?.addEventListener('abort', leave, { once: true })

  let pause: ReturnType<typeof setTimeout> | undefined
  const expect = (ms: number) => {
    clearTimeout(pause)
    if (ms > 0) pause = setTimeout(() => stop(new ConnectionError('TIMEOUT')), ms)
  }
  /** Set when `onResponse` itself says no: the line was fine. */
  let refusal: unknown
  const total =
    totalMs > 0 ? setTimeout(() => stop(new ConnectionError('TIMEOUT')), totalMs) : undefined

  try {
    expect(answerMs)
    const response = await Promise.race([
      (options.fetchImpl ?? fetch)(url, { ...init, signal: controller.signal }),
      stopped,
    ])
    try {
      options.onResponse?.(response)
    } catch (cause) {
      refusal = cause
      if (response.status >= 500) health.noteFailure()
      else health.noteAnswer()
      controller.abort()
      throw cause
    }
    const pieces: Uint8Array[] = []
    const take = (piece: Uint8Array) => {
      if (options.onPiece) options.onPiece(piece)
      else pieces.push(piece)
    }
    expect(stallMs)
    if (response.body) {
      const reader = response.body.getReader()
      try {
        for (;;) {
          const { done, value } = await Promise.race([reader.read(), stopped])
          if (done) break
          take(value)
          expect(stallMs)
        }
      } catch (cause) {
        void reader.cancel().catch(() => undefined)
        throw cause
      }
    } else take(new Uint8Array(await Promise.race([response.arrayBuffer(), stopped])))
    if (response.status >= 500) health.noteFailure()
    else health.noteAnswer()
    return { response, pieces }
  } catch (cause) {
    if (outer?.aborted || (refusal !== undefined && cause === refusal)) throw cause
    health.noteFailure()
    throw cause instanceof ConnectionError ? cause : new ConnectionError('NETWORK', { cause })
  } finally {
    clearTimeout(pause)
    clearTimeout(total)
    outer?.removeEventListener('abort', leave)
  }
}

export function joinPieces(pieces: Uint8Array[]) {
  if (pieces.length === 1) return pieces[0]!
  const joined = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.byteLength, 0))
  let offset = 0
  for (const piece of pieces) {
    joined.set(piece, offset)
    offset += piece.byteLength
  }
  return joined
}
