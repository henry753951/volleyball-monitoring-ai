import { createMediaSourceClient } from '~/lib/media/mediaSourceClient'
import { useUploads } from './useUploads'

export interface SourceDraft {
  kind: 'local_mp4' | 'rtmp' | 'youtube'
  file: File | null
  url: string
  picture?: string | null
}
/** A source that the server did not take, so that nobody has to write it again. */
export const useFailedSource = () =>
  useState<{ matchId: string; kind: SourceDraft['kind']; url: string; error: string } | null>(
    'match-source-failed',
    () => null,
  )

/** Gives a match its film or stream. It never throws: what went wrong stands on the setup page. */
export function useMatchSource() {
  const failed = useFailedSource()
  const uploads = useUploads()
  return async (matchId: string, { kind, file, url, picture }: SourceDraft) => {
    failed.value = null
    if (kind === 'local_mp4') {
      // Goes on by itself, also on other pages.
      if (file) void uploads.send(matchId, file, picture)
      return
    }
    try {
      await createMediaSourceClient().create(
        matchId,
        kind === 'rtmp' ? { kind, label: '' } : { kind, label: '', url: url.trim() },
      )
    } catch (cause) {
      const error =
        cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
          ? cause.message
          : '連線中斷，請再試一次。'
      failed.value = { matchId, kind, url, error }
    }
  }
}
