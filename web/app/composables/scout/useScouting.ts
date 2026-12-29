import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  createGraphQLTransport,
  GraphQLRequestError,
  readableReadError,
} from '~/lib/app/coreDomain'
import { scoutingRows, type ScoutNote } from '~/utils/scout/scouting'

interface Entry {
  matchId: string
  teamId: string
  rallyId: string
  note: ScoutNote
  version: number
}
interface Records {
  canEdit: boolean
  items: Entry[]
}

export function useScouting(
  match: () => CoachMatchState['match'] | null,
  analytics: () => CoachMatchAnalytics | null,
) {
  const transport = createGraphQLTransport(useRuntimeConfig().public.graphqlPath)
  const id = computed(() => match()?.id)
  const { data, error, status, refresh } = useAsyncData(
    () => 'scouting:' + id.value,
    async () => {
      if (!id.value) return { canEdit: false, items: [] }
      const result = await transport.request<{ scoutingNotes: Records }>(
        'query ScoutingNotes($matchId: ID!) { scoutingNotes(matchId: $matchId) }',
        { matchId: id.value },
      )
      return result.scoutingNotes
    },
    { server: false, deep: false },
  )
  const entries = computed(
    () =>
      new Map(
        (data.value?.items ?? []).filter(x => x.matchId === id.value).map(e => [e.rallyId, e]),
      ),
  )
  const notes = computed(() =>
    Object.fromEntries(
      [...entries.value]
        .filter(([, e]) => Object.keys(e.note).length)
        .map(([key, e]) => [key, { ...e.note, teamId: e.teamId }]),
    ),
  )
  const rows = computed(() => scoutingRows(analytics(), notes.value, match()))
  const busy = ref(false)
  const message = ref('')
  async function save(rallyId: string, teamId: string, note: ScoutNote, expectedVersion: number) {
    if (!data.value?.canEdit || busy.value) return false
    busy.value = true
    message.value = ''
    try {
      const { saveScoutingNote: entry } = await transport.request<{ saveScoutingNote: Entry }>(
        'mutation SaveScoutingNote($matchId: ID!, $rallyId: ID!, $teamId: ID!, $expectedVersion: Int!, $note: JSON!) { saveScoutingNote(matchId: $matchId, rallyId: $rallyId, teamId: $teamId, expectedVersion: $expectedVersion, note: $note) }',
        { matchId: id.value, rallyId, teamId, expectedVersion, note },
      )
      if (entry.matchId !== id.value) return false
      data.value = {
        ...data.value,
        items: [...data.value.items.filter(x => x.rallyId !== rallyId), entry],
      }
      return true
    } catch (cause) {
      if (cause instanceof GraphQLRequestError && cause.code === 'CONFLICT') {
        message.value = '別人已改過這一球，這次沒有覆蓋。請先保留自己的修改，關閉後再開啟最新紀錄。'
        await refresh()
      } else message.value = readableReadError(cause).message
      return false
    } finally {
      busy.value = false
    }
  }
  return {
    rows,
    notes,
    entries,
    busy,
    message,
    save,
    refresh,
    canEdit: computed(() => !!data.value?.canEdit && !error.value),
    loading: computed(() => status.value === 'pending'),
    error,
  }
}
