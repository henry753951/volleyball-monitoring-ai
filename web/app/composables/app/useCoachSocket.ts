import { createCoachSocket, type CoachSocketState } from '~/lib/coach/coachSocket'

const state = ref<CoachSocketState>('connecting')
const latencyMs = ref<number | null>(null)
let connection: ReturnType<typeof createCoachSocket> | null = null

/** The server's push channel. All callers share one connection; the last one closes it. */
export function useCoachSocket() {
  const { coachWsUrl } = usePublicEndpoints()
  let leave: (() => void) | null = null

  onMounted(() => {
    connection ??= createCoachSocket({
      url: () => coachWsUrl.value,
      onState: (next, latency) => {
        state.value = next
        latencyMs.value = latency
      },
      onMessage: value => {
        if (value.type === 'match_state_invalidated' && typeof value.match_id === 'string')
          window.dispatchEvent(
            new CustomEvent('vollyai:match-state-invalidated', { detail: value }),
          )
      },
    })
    leave = connection.use()
  })
  onBeforeUnmount(() => {
    leave?.()
    leave = null
  })

  return { state: readonly(state), latencyMs: readonly(latencyMs) }
}
