import { computed, shallowReactive, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { CoachMatchAnalytics } from '~/lib/coachDomain'
import { createGraphQLTransport } from '~/lib/coreDomain'
import { matchFlights, type RawFlight } from '~/utils/flights'

const AGAIN_MS = 20_000
/** Right after a restart of the server the first answer takes long. */
const RETRY_MS = 4_000
const TRIES = 6
const answers = shallowReactive(new Map<string, RawFlight[]>())
const asked = new Map<string, { at: number; hits: number }>()

async function ask(matchId: string, hits: number, left = TRIES) {
  const last = asked.get(matchId)
  if (last && (last.hits === hits || Date.now() - last.at < AGAIN_MS)) return
  asked.set(matchId, { at: Date.now(), hits })
  const answer = await createGraphQLTransport('/graphql')
    .request<{ coachBallFlights: RawFlight[] | null }>(
      'query CoachBallFlights($matchId: ID!) { coachBallFlights(matchId: $matchId) }',
      { matchId },
    )
    .catch(() => null)
  if (answer?.coachBallFlights) answers.set(matchId, answer.coachBallFlights)
  else {
    asked.delete(matchId)
    if (left > 1) setTimeout(() => void ask(matchId, hits, left - 1), RETRY_MS)
  }
}

/** Every serve and attack of a match through the air. Asked for once somebody wants to see them. */
export function useBallFlights(
  matchId: MaybeRefOrGetter<string>,
  analytics: MaybeRefOrGetter<CoachMatchAnalytics | null>,
  wanted: MaybeRefOrGetter<boolean> = true,
) {
  watch(
    () => [toValue(wanted), toValue(matchId), toValue(analytics)?.action_events?.length] as const,
    ([want, id, hits]) => {
      if (want && id && hits && typeof window !== 'undefined') void ask(id, hits)
    },
    { immediate: true },
  )
  const flights = computed(() => {
    const raw = answers.get(toValue(matchId))
    const current = toValue(analytics)
    return raw && current ? matchFlights(current, raw) : []
  })
  return { flights, ready: computed(() => answers.has(toValue(matchId))) }
}
