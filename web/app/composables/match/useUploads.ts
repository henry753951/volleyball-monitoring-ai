import { computed, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'
import { createMediaSourceClient } from '~/lib/media/mediaSourceClient'

export interface FilmUpload {
  matchId: string
  file: File
  /** A moment of the film, chosen before it was sent: it shows who stands where. */
  picture: string | null
  state: 'sending' | 'received' | 'failed' | 'stopped'
  sent: number
  total: number
  /** Seconds; null until the speed is known. */
  secondsLeft: number | null
  error: string | null
}

/** The speed of a line changes; only the last moments say something about the rest. */
const SPEED_OVER_MS = 15_000
const SPEED_AFTER_MS = 2_000

/* Of the tab and not of a page, so that a film goes on while somebody looks at other pages. */
const uploads = shallowRef<Record<string, FilmUpload>>({})
const stops = new Map<string, AbortController>()

function change(matchId: string, part: Partial<FilmUpload>) {
  const upload = uploads.value[matchId]
  if (upload) uploads.value = { ...uploads.value, [matchId]: { ...upload, ...part } }
  guard()
}

function warn(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}
/** Closing the tab ends an upload, so the browser asks first. */
function guard() {
  window.removeEventListener('beforeunload', warn)
  if (Object.values(uploads.value).some(upload => upload.state === 'sending'))
    window.addEventListener('beforeunload', warn)
}

/** Resolves when the server has the whole film; a failure stands in the upload. */
async function send(matchId: string, file: File, picture: string | null = null) {
  if (uploads.value[matchId]?.state === 'sending') return
  const stop = new AbortController()
  stops.set(matchId, stop)
  uploads.value = {
    ...uploads.value,
    [matchId]: {
      matchId,
      file,
      picture,
      state: 'sending',
      sent: 0,
      total: file.size,
      secondsLeft: null,
      error: null,
    },
  }
  guard()
  const samples: { at: number; sent: number }[] = []
  try {
    await createMediaSourceClient().create(
      matchId,
      { kind: 'local_mp4', label: file.name.slice(0, 120), file },
      {
        signal: stop.signal,
        onProgress(sent, total) {
          const at = Date.now()
          samples.push({ at, sent })
          while (at - samples[0]!.at > SPEED_OVER_MS) samples.shift()
          const [first] = samples
          const speed = (sent - first!.sent) / (at - first!.at)
          change(matchId, {
            sent,
            total,
            secondsLeft:
              at - first!.at >= SPEED_AFTER_MS && speed > 0 ? (total - sent) / speed / 1_000 : null,
          })
        },
      },
    )
    change(matchId, { state: 'received', secondsLeft: null })
  } catch (cause) {
    const stopped = stop.signal.aborted
    change(matchId, {
      state: stopped ? 'stopped' : 'failed',
      secondsLeft: null,
      error: stopped ? null : cause instanceof Error ? cause.message : '影片沒有傳完。',
    })
  } finally {
    stops.delete(matchId)
  }
}

export function useUploads() {
  return {
    uploads,
    send,
    cancel: (matchId: string) => stops.get(matchId)?.abort(),
    retry(matchId: string) {
      const upload = uploads.value[matchId]
      return upload ? send(matchId, upload.file, upload.picture) : Promise.resolve()
    },
    forget(matchId: string) {
      stops.get(matchId)?.abort()
      const { [matchId]: _gone, ...rest } = uploads.value
      uploads.value = rest
      guard()
    },
  }
}
export const useUpload = (matchId: MaybeRefOrGetter<string>) =>
  computed(() => uploads.value[toValue(matchId)] ?? null)
