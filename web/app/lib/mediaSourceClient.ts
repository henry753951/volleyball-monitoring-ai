export type MatchMediaSourceDraft =
  | { kind: 'youtube'; label: string; url: string }
  | { kind: 'local_mp4'; label: string; file: File }
  | { kind: 'rtmp'; label: string }
  | { kind: 'later' }

export interface RtmpSourceCredentials {
  publish_url: string
  rtmp_url: string
  stream_key: string
}

export interface MediaSourceCreateResponse {
  capture_session?: {
    id: string
    ingest_path: string
    match_id: string
    source_kind: string
    source_label: string | null
    status: string
    health: string
  }
  rtmp?: RtmpSourceCredentials
}

export interface MediaSourceClientOptions {
  baseUrl?: string
  fetcher?: typeof fetch
}

export interface MediaSourceCreateOptions {
  /** How much of the film has been sent. */
  onProgress?: (sent: number, total: number) => void
  signal?: AbortSignal
}

/** `fetch` does not tell how much of a body has been sent. */
export function sendWithProgress(
  url: string,
  body: FormData,
  options: MediaSourceCreateOptions = {},
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    const stop = () => request.abort()
    const settled = () => options.signal?.removeEventListener('abort', stop)
    request.open('POST', url)
    request.withCredentials = true
    request.upload.addEventListener('progress', event => {
      if (event.lengthComputable) options.onProgress?.(event.loaded, event.total)
    })
    request.addEventListener('load', () => {
      settled()
      resolve(new Response(request.responseText || null, { status: request.status }))
    })
    request.addEventListener('error', () => {
      settled()
      reject(new Error('連線中斷，影片沒有傳完。'))
    })
    request.addEventListener('abort', () => {
      settled()
      reject(new DOMException('上傳已取消', 'AbortError'))
    })
    if (options.signal?.aborted) {
      reject(new DOMException('上傳已取消', 'AbortError'))
      return
    }
    options.signal?.addEventListener('abort', stop)
    request.send(body)
  })
}

export interface YoutubeAuthStatus {
  browser: 'running' | 'offline' | 'unknown'
  cookieAvailable: boolean
  sessionState: 'available' | 'login_required' | 'unknown'
  revision: string | null
  profileUpdatedAt: string | null
  lastReadAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
}

/** The server gives some refusals only as a code. */
const REFUSED: Record<string, string> = {
  MEDIA_DATA_PRESENT: '這個影片已經有找到的球，所以不能只移除影片。要的話請刪除整個場次。',
  MEDIA_SOURCE_ACTIVE: '這個影片還在處理，請等一下再試。',
  MEDIA_SOURCE_COMPLETED: '這個影片已經處理完了。',
  UNAUTHENTICATED: '登入已過期，請重新登入。',
}
async function responseError(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => null)) as {
    code?: unknown
    message?: unknown
  } | null
  const known = REFUSED[String(body?.code)]
  if (known) return new Error(known)
  return new Error(
    typeof body?.message === 'string' ? body.message : `影片沒有處理成功（${response.status}）`,
  )
}

export function createMediaSourceClient(options: MediaSourceClientOptions = {}) {
  const baseUrl = options.baseUrl ?? '/api/v1'
  const fetcher = options.fetcher ?? fetch
  return {
    async create(
      matchId: string,
      source: MatchMediaSourceDraft,
      following?: MediaSourceCreateOptions,
    ): Promise<MediaSourceCreateResponse | null> {
      if (source.kind === 'later') return null
      if (source.kind === 'youtube') {
        const response = await fetcher(`${baseUrl}/media-sources/youtube`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            match_id: matchId,
            source_label: source.label || undefined,
            source_url: source.url,
          }),
        })
        if (!response.ok) throw await responseError(response)
        return (await response.json()) as MediaSourceCreateResponse
      }
      if (source.kind === 'rtmp') {
        const response = await fetcher(`${baseUrl}/media-sources/rtmp`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            match_id: matchId,
            source_label: source.label || undefined,
          }),
        })
        if (!response.ok) throw await responseError(response)
        return (await response.json()) as MediaSourceCreateResponse
      }
      const body = new FormData()
      body.append('match_id', matchId)
      if (source.label) body.append('source_label', source.label)
      body.append('file', source.file, source.file.name)
      const url = `${baseUrl}/media-sources/upload`
      const response = following
        ? await sendWithProgress(url, body, following)
        : await fetcher(url, { method: 'POST', credentials: 'include', body })
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as MediaSourceCreateResponse
    },
    async rtmpCredentials(captureSessionId: string): Promise<RtmpSourceCredentials> {
      const response = await fetcher(
        `${baseUrl}/media-sources/rtmp/${encodeURIComponent(captureSessionId)}`,
        { credentials: 'include' },
      )
      if (!response.ok) throw await responseError(response)
      const body = (await response.json()) as { rtmp?: RtmpSourceCredentials }
      if (!body.rtmp) throw new Error('RTMP 來源憑證不存在')
      return body.rtmp
    },
    async youtubeAuthStatus(): Promise<YoutubeAuthStatus> {
      const response = await fetcher(`${baseUrl}/media-sources/youtube-auth/status`, {
        credentials: 'include',
      })
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as YoutubeAuthStatus
    },
    async refreshYoutubeAuth(): Promise<YoutubeAuthStatus> {
      const response = await fetcher(`${baseUrl}/media-sources/youtube-auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      })
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as YoutubeAuthStatus
    },
    async retryYoutubeSource(captureSessionId: string): Promise<{ attempt: number }> {
      const response = await fetcher(
        `${baseUrl}/media-sources/youtube/${encodeURIComponent(captureSessionId)}/retry`,
        { method: 'POST', credentials: 'include' },
      )
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as { attempt: number }
    },
    async retryMediaSource(
      captureSessionId: string,
      sourceKind?: string,
    ): Promise<{ attempt: number; source_kind?: string }> {
      const isYoutube = sourceKind?.trim().toLowerCase().startsWith('youtube')
      const path = isYoutube
        ? `/media-sources/youtube/${encodeURIComponent(captureSessionId)}/retry`
        : `/media-sources/${encodeURIComponent(captureSessionId)}/retry`
      const response = await fetcher(`${baseUrl}${path}`, {
        method: 'POST',
        credentials: 'include',
      })
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as { attempt: number; source_kind?: string }
    },
    async clearMediaSource(captureSessionId: string): Promise<{ cleared: boolean }> {
      const response = await fetcher(
        `${baseUrl}/media-sources/${encodeURIComponent(captureSessionId)}`,
        { method: 'DELETE', credentials: 'include' },
      )
      if (!response.ok) throw await responseError(response)
      return (await response.json()) as { cleared: boolean }
    },
  }
}
