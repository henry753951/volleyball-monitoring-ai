import { watch, shallowRef, ref } from 'vue'
import { unpackMotion } from '@volleyball-monitoring/contracts'
import type { MotionMedia } from '~/utils/replay/motionLayers'
export type Polygons = number[][][]
export interface Segments {
  people: Record<string, Polygons>
  parts?: Record<string, Record<string, Polygons>>
  net: Polygons
  court: Polygons
  ball: Polygons
}
export interface SegmentMedia {
  version: 1
  sha256: string
  runId: string
  frames: Segments[]
}
export const motionAddress = (run: string, segments = false) =>
  '/api/v1/analysis-runs/' +
  encodeURIComponent(run) +
  '/motion' +
  (segments ? '?layer=segments' : '?format=pack')

/** The small form; a rally from before it exists still comes as the long one. */
export const readMotion = async (response: Response): Promise<unknown> =>
  response.headers.get('content-type')?.includes('octet-stream')
    ? unpackMotion(await response.arrayBuffer())
    : response.json()

/** The next clips, as they came: reading them waits until they are shown, so nothing stutters. */
const KEPT = 3
const ahead = new Map<string, { answer: Promise<Response | null>; stop: () => void }>()
/** Loads the players of a rally that comes next. A failure does not matter here. */
export function prefetchMotion(run: string | null | undefined, segments = false) {
  if (!run || typeof window === 'undefined') return
  const url = motionAddress(run, segments)
  if (ahead.has(url)) return
  const abort = new AbortController()
  const { signal } = abort
  const answer = fetch(url, { credentials: 'include', cache: 'no-cache', priority: 'low', signal })
    .then(async response => {
      if (!response.ok) throw new Error('motion')
      return new Response(await response.arrayBuffer(), { headers: response.headers })
    })
    .catch(() => {
      if (ahead.get(url)?.answer === answer) ahead.delete(url)
      return null
    })
  ahead.set(url, { answer, stop: () => abort.abort() })
  for (const [old, { stop }] of ahead) {
    if (ahead.size <= KEPT) break
    // Somebody who steps on quickly leaves no downloads behind.
    stop()
    ahead.delete(old)
  }
}

export function useMotionMedia<T extends MotionMedia | SegmentMedia>(
  run: () => string | null,
  segments: boolean,
  availability?: (v: boolean | undefined) => void,
) {
  const media = shallowRef<T | null>(null)
  const status = ref('')
  watch(
    run,
    (id, _, clean) => {
      media.value = null
      status.value = ''
      availability?.(undefined)
      if (!id || typeof window === 'undefined') return
      const abort = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      clean(() => {
        abort.abort()
        clearTimeout(timer)
      })
      const name = segments ? '分割' : '動作'
      status.value = name + '載入中'
      const url = motionAddress(id, segments)
      const load = async (attempt: number) => {
        try {
          const early = attempt ? null : await ahead.get(url)?.answer
          ahead.delete(url)
          if (abort.signal.aborted) return
          const response =
            early ??
            (await fetch(url, {
              credentials: 'include',
              signal: abort.signal,
              cache: 'no-cache',
            }))
          if (abort.signal.aborted) return
          if (response.status === 404) {
            // Only recently completed runs can carry a server retry hint. A
            // normal missing overlay on an older match is final immediately.
            const seconds = Number(response.headers.get('retry-after'))
            if (attempt < 4 && Number.isInteger(seconds) && seconds > 0 && seconds <= 4) {
              status.value = name + '資料尚未就緒，將自動重試'
              timer = setTimeout(() => void load(attempt + 1), seconds * 1000 * 2 ** attempt)
              return
            }
            availability?.(false)
            status.value = '本回合尚無' + name + '資料'
            return
          }
          if (!response.ok) throw new Error('media')
          const data = (await readMotion(response)) as T
          if (abort.signal.aborted) return
          if (
            data.runId !== id ||
            data.version !== 1 ||
            !Array.isArray(data.frames) ||
            !data.frames.length
          )
            throw new Error('format')
          media.value = data
          availability?.(true)
          status.value = ''
        } catch {
          if (!abort.signal.aborted) status.value = name + '暫時讀不到'
        }
      }
      void load(0)
    },
    { immediate: true },
  )
  return { media, status }
}
