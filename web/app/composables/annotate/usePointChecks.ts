import { useDebounceFn } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue'
import {
  createCoachDomainClient,
  type BallLanding,
  type CoachMatchState,
} from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'
import { pointChecks } from '~/utils/annotate/pointCheck'

const WAIT_MS = 3_000

/** Where the ball came down in every rally, as a check on who got the point. */
export function usePointChecks(match: Readonly<Ref<CoachMatchState['match'] | null>>) {
  const landings = shallowRef<BallLanding[]>([])
  let stopped = false
  onScopeDispose(() => (stopped = true))
  const read = async () => {
    const id = match.value?.id
    if (!id || stopped) return
    try {
      const found = await createCoachDomainClient(createGraphQLTransport('/graphql')).ballLandings(
        id,
      )
      if (!stopped && match.value?.id === id) landings.value = found
    } catch (cause) {
      console.warn('[landings]', cause)
    }
  }
  // Several rallies may come back at the same time.
  const later = useDebounceFn(read, WAIT_MS)
  /** Changes when a rally is analysed, analysed again, or a hit in it is moved. */
  const analysed = computed(() => {
    const done = match.value?.rallies.flatMap(({ submission: { analysis } }) =>
      analysis?.status === 'completed'
        ? [`${analysis.id}/${analysis.version}/${analysis.contact_count}`]
        : [],
    )
    return `${match.value?.id}:${done?.join() ?? ''}`
  })
  watch(
    analysed,
    (_now, before) => {
      if (match.value) void (before === undefined || !landings.value.length ? read() : later())
    },
    { immediate: true },
  )
  return computed(() => (match.value ? pointChecks(match.value, landings.value) : new Map()))
}
