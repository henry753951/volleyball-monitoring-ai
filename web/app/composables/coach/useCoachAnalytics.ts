import type { MaybeRefOrGetter } from 'vue'
import { useMatchAnalyticsResource } from '../match/useMatchStore'

/**
 * `profile: 'summary'` leaves out the track list, which is most of the size. Only the player page
 * needs it. `refreshIntervalMs` is the fastest rate; see `useCoachMatchState`.
 */
export function useCoachAnalytics(
  matchId: MaybeRefOrGetter<string>,
  options: { refreshIntervalMs?: number; profile?: 'summary' | 'tracks' } = {},
) {
  return useMatchAnalyticsResource(matchId, options)
}
