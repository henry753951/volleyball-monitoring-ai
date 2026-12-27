import { watch, shallowRef, ref } from 'vue'
import type { MotionMedia } from '~/utils/motionLayers'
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
      const url =
        '/api/v1/analysis-runs/' +
        encodeURIComponent(id) +
        '/motion' +
        (segments ? '?layer=segments' : '')
      const load = async (attempt: number) => {
        try {
          const response = await fetch(url, {
            credentials: 'include',
            signal: abort.signal,
            cache: 'no-store',
          })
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
          const data = (await response.json()) as T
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
