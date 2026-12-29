import { computed, onScopeDispose, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { createGraphQLTransport } from '~/lib/app/coreDomain'
import { createRallyScanClient, isScanActive, type RallyScanState } from '~/lib/match/rallyScan'

const POLL_MS = 5_000

/** How far the AI has looked for rallies in one film or stream. */
export function useRallyScan(
  matchId: MaybeRefOrGetter<string>,
  captureId: MaybeRefOrGetter<string | null>,
  /** The film still arrives, so a search may begin at any moment. */
  arriving: MaybeRefOrGetter<boolean>,
) {
  const client = createRallyScanClient(createGraphQLTransport('/graphql'))
  /** Undefined until the server has answered; null when nobody ever looked at it. */
  const scan = shallowRef<RallyScanState | null | undefined>(undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  async function load() {
    clearTimeout(timer)
    const current = ++generation
    const capture = toValue(captureId)
    if (!capture || typeof window === 'undefined') return
    try {
      if (document.visibilityState !== 'hidden' || scan.value === undefined) {
        const next = await client.load(toValue(matchId), capture)
        if (current !== generation) return
        scan.value = next
      }
    } catch (cause) {
      // Viewers may not see it; then the page says nothing about it.
      console.warn('[scan]', cause)
      if (current !== generation) return
    }
    if (isScanActive(scan.value ?? null) || toValue(arriving))
      timer = setTimeout(() => void load(), POLL_MS)
  }
  watch(
    [() => toValue(captureId), () => toValue(arriving)] as const,
    ([capture], before) => {
      if (capture !== before?.[0]) scan.value = undefined
      void load()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation += 1
    clearTimeout(timer)
  })
  return {
    scan: computed(() => scan.value),
    /** Looks at the whole film. What a person marked is never changed. */
    async start() {
      const capture = toValue(captureId)
      if (!capture) return
      await client.start(toValue(matchId), capture, true)
      await load()
    },
    async follow(enabled: boolean) {
      const capture = toValue(captureId)
      if (!capture) return
      await client.follow(toValue(matchId), capture, enabled)
      await load()
    },
  }
}
