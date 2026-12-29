import { computed, onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { omeLiveManifestUrl } from '~/lib/media/omeLivePlayback'

const RETRY_MS = 5_000

/** The address of the live stream of a capture; it is asked for again until the source is there. */
export function useLiveManifest(captureId: MaybeRefOrGetter<string | null>) {
  const endpoints = usePublicEndpoints()
  const url = ref<string | null>(null)
  const id = computed(() => toValue(captureId))
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  async function open(capture: string) {
    const session = await useCoreDomain()
      .captureSession(capture)
      .catch(() => null)
    if (stopped || capture !== id.value) return
    if (session?.ingestPath)
      url.value = omeLiveManifestUrl(endpoints.liveHlsBaseUrl.value, session.ingestPath)
    else retry = setTimeout(() => void open(capture), RETRY_MS)
  }
  watch(
    id,
    capture => {
      clearTimeout(retry)
      url.value = null
      if (capture && import.meta.client) void open(capture)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    stopped = true
    clearTimeout(retry)
  })
  return url
}
