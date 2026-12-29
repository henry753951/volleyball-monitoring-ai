import { computed, shallowReactive, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { CoachMatchAnalytics } from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'
import { matchFlights, type RawFlight } from '~/utils/court/flights'

const AGAIN_MS = 20_000
/** Right after a restart of the server the first answer takes long. */
const RETRY_MS = 4_000
const TRIES = 6
const answers = shallowReactive(new Map<string, RawFlight[]>())
interface Asked {
  at: number
  hits: string
  /** The hits changed soon after the last question; they are asked for when its time is over. */
  later?: ReturnType<typeof setTimeout>
}
const asked = new Map<string, Asked>()
/** One match is watched at a time; coming back to the one before it needs no new answer. */
const KEPT = 2

/** Changes with every hit that is moved, added, taken away or called something else. */
export function hitsKey(events: CoachMatchAnalytics['action_events']) {
  let hash = 7
  for (const { id, action_key, anchor_time_us, analysis_run_id } of events ?? [])
    for (const letter of `${id}${action_key}${anchor_time_us}${analysis_run_id}`)
      hash = (hash * 31 + letter.charCodeAt(0)) | 0
  return events?.length ? `${events.length}:${hash}` : ''
}

function keepUp(matchId: string, hits: string) {
  const last = asked.get(matchId)
  clearTimeout(last?.later)
  if (last?.hits === hits) return
  const wait = last ? last.at + AGAIN_MS - Date.now() : 0
  if (last && wait > 0) last.later = setTimeout(() => void ask(matchId, hits), wait)
  else void ask(matchId, hits)
}

async function ask(matchId: string, hits: string, left = TRIES) {
  const mine: Asked = { at: Date.now(), hits }
  asked.set(matchId, mine)
  const answer = await createGraphQLTransport('/graphql')
    .request<{ coachBallFlights: RawFlight[] | null }>(
      'query CoachBallFlights($matchId: ID!) { coachBallFlights(matchId: $matchId) }',
      { matchId },
    )
    .catch(() => null)
  // Something newer was asked for meanwhile.
  if (asked.get(matchId) !== mine) return
  if (answer?.coachBallFlights) {
    answers.delete(matchId)
    answers.set(matchId, answer.coachBallFlights)
    if (answers.size > KEPT) {
      const oldest = answers.keys().next().value!
      answers.delete(oldest)
      asked.delete(oldest)
    }
  } else if (left > 1) {
    clearTimeout(mine.later)
    mine.later = setTimeout(() => void ask(matchId, hits, left - 1), RETRY_MS)
  } else asked.delete(matchId)
}

/** Every serve and attack of a match through the air. Asked for once somebody wants to see them. */
export function useBallFlights(
  matchId: MaybeRefOrGetter<string>,
  analytics: MaybeRefOrGetter<CoachMatchAnalytics | null>,
  wanted: MaybeRefOrGetter<boolean> = true,
) {
  watch(
    () => [toValue(wanted), toValue(matchId), hitsKey(toValue(analytics)?.action_events)] as const,
    ([want, id, hits]) => {
      if (want && id && hits && typeof window !== 'undefined') keepUp(id, hits)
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
