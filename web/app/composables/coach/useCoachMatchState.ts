import type { MaybeRefOrGetter } from 'vue'
import { useMatchStateResource } from '../match/useMatchStore'

/** `refreshIntervalMs` is the fastest rate; the store asks less often when nothing is running. */
export function useCoachMatchState(
  matchId: MaybeRefOrGetter<string>,
  options: { refreshIntervalMs?: number; profile?: 'full' | 'annotation' | 'coach' } = {},
) {
  return useMatchStateResource(matchId, options)
}
