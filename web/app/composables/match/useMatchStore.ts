import {
  computed,
  onMounted,
  onUnmounted,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
} from 'vue'
import { clearAnswers, readAnswer, removeAnswer, writeAnswer } from '~/lib/app/answerStorage'
import {
  createCoachDomainClient,
  emptyCoachAnswer,
  restoreCoachAnswer,
  type CoachAnalyticsProfile,
  type CoachMatchAnalytics,
  type CoachMatchState,
  type CoachStateProfile,
} from '~/lib/coach/coachDomain'
import { createGraphQLTransport, readableReadError } from '~/lib/app/coreDomain'
import { retryDelay } from '~/lib/app/netHealth'
import { noteRead, noteReadFailure } from '~/lib/app/readState'
import {
  createSharedResource,
  type PollContext,
  type SharedResource,
} from '~/lib/app/sharedResource'
import { captureNeedsPolling, hasActiveRallyProcessing } from '~/utils/annotate/annotationPolling'
import { dataSaverActive, startDataSaver } from '../app/useDataSaver'

/** Matches kept in memory after their last page has closed. */
const KEPT_MATCHES = 3
/** The time in the storage may lag behind this much while the data stays the same. */
const TIME_WRITE_MS = 30_000
const TEXT_WRITE_MS = 15_000
/** Figures follow a change of the match state, but not every single step of an analysis. */
const ANALYTICS_GAP_MS = 3_000

export interface MatchPollContext extends PollContext {
  kind: 'state' | 'analytics'
  /** A capture is running or a rally is being worked on. */
  busy: boolean
  saver: boolean
  /** The big screen and the desk: Safari calls a covered window hidden, but people watch it. */
  onAir: boolean
}

/**
 * An automatic replay starts from the state poll, so that one stays at 2 s while anything runs. The
 * analytics follow the state; their own interval only catches what the state does not show.
 */
export function matchPollDelay(context: MatchPollContext, random?: () => number): number | null {
  if (!context.visible && !context.onAir) return null
  if (context.failures) return retryDelay(context.failures, random)
  const { busy, saver } = context
  const floor =
    context.kind === 'state'
      ? busy
        ? saver
          ? 5_000
          : 2_000
        : saver
          ? 30_000
          : 10_000
      : busy
        ? saver
          ? 30_000
          : 15_000
        : saver
          ? 120_000
          : 60_000
  // On a slow line one request must not follow directly on the last one.
  return Math.max(context.wantedMs, floor, Math.min(10_000, context.lastMs * 3))
}

export function matchIsBusy(state: CoachMatchState | null) {
  if (!state) return true
  return (
    (state.match.captures ?? []).some(capture => captureNeedsPolling(capture.status)) ||
    hasActiveRallyProcessing(state.match.rallies)
  )
}

interface MatchEntry {
  usedAt: number
  states: Map<CoachStateProfile, SharedResource<CoachMatchState>>
  analytics: Map<CoachAnalyticsProfile, SharedResource<CoachMatchAnalytics>>
}

const entries = new Map<string, MatchEntry>()
/** Moves on logout, so that a planned write does not bring the data back. */
let epoch = 0

function resourcesOf(entry: MatchEntry) {
  return [...entry.states.values(), ...entry.analytics.values()]
}

const onAirPage = () =>
  typeof location !== 'undefined' && /^\/(stage|director)\//.test(location.pathname)

function busyMatch(matchId: string) {
  const states = entries.get(matchId)?.states
  return matchIsBusy(
    states?.get('coach')?.data.value ?? states?.get('annotation')?.data.value ?? null,
  )
}

function createResource<T>(
  kind: MatchPollContext['kind'],
  matchId: string,
  profile: CoachStateProfile | CoachAnalyticsProfile,
  onChange?: (value: T | null) => void,
) {
  const answer = emptyCoachAnswer<T>()
  const field = kind === 'state' ? 'coachMatchState' : 'coachMatchAnalytics'
  const key = `${kind}:${profile}:${matchId}`
  // The annotation page edits what it shows, so it never starts from an old copy.
  const stored = profile !== 'annotation' && profile !== 'full'
  let answerEpoch = epoch
  let textAt = 0
  let timeAt = 0
  let textTimer: ReturnType<typeof setTimeout> | undefined

  function saveText(at: number) {
    clearTimeout(textTimer)
    textTimer = setTimeout(
      () => {
        if (answer.text === null || epoch !== answerEpoch) return
        textAt = timeAt = Date.now()
        void writeAnswer(key, answer.text, at)
      },
      Math.max(0, textAt + TEXT_WRITE_MS - Date.now()),
    )
  }

  const resource = createSharedResource<T>({
    load: async () => {
      if (epoch !== answerEpoch) {
        answerEpoch = epoch
        Object.assign(answer, emptyCoachAnswer<T>())
      }
      const client = createCoachDomainClient(createGraphQLTransport('/graphql'))
      const value =
        kind === 'state'
          ? await client.matchState(matchId, profile as CoachStateProfile, answer as never)
          : await client.analytics(matchId, profile as CoachAnalyticsProfile, answer as never)
      return value as T | null
    },
    pollDelay: context =>
      matchPollDelay({
        ...context,
        kind,
        busy: busyMatch(matchId),
        saver: dataSaverActive.value,
        onAir: onAirPage(),
      }),
    // The annotation page refreshes after its own change; an answer from before that is no use.
    joinRefresh: kind === 'state' && profile !== 'annotation',
    readableError: cause => {
      noteReadFailure(cause)
      return readableReadError(cause)
    },
    onAnswer: (value, at, changed, first) => {
      noteRead()
      if (stored) {
        if (value === null) void removeAnswer(key)
        else if (changed) saveText(at)
        else if (at - timeAt > TIME_WRITE_MS) {
          timeAt = at
          void writeAnswer(key, null, at)
        }
      }
      if (changed && !first) onChange?.(value)
    },
    ...(stored
      ? {
          restore: async () => {
            const saved = await readAnswer(key)
            // A request that is already answered owns the memory of the last answer.
            if (!saved || answer.value) return null
            const value = restoreCoachAnswer(answer, field, saved.text)
            return value && { value, at: saved.at }
          },
        }
      : {}),
  })
  return resource
}

function matchEntry(matchId: string) {
  let entry = entries.get(matchId)
  if (!entry) {
    entry = { usedAt: 0, states: new Map(), analytics: new Map() }
    entries.set(matchId, entry)
  }
  entry.usedAt = Date.now()
  return entry
}

function stateResource(matchId: string, profile: CoachStateProfile) {
  const { states } = matchEntry(matchId)
  let resource = states.get(profile)
  if (!resource) {
    resource = createResource<CoachMatchState>('state', matchId, profile, () => {
      for (const analytics of entries.get(matchId)?.analytics.values() ?? [])
        analytics.nudge(ANALYTICS_GAP_MS)
    })
    states.set(profile, resource)
  }
  return resource
}

function analyticsResource(matchId: string, profile: CoachAnalyticsProfile) {
  const { analytics } = matchEntry(matchId)
  let resource = analytics.get(profile)
  if (!resource) {
    resource = createResource<CoachMatchAnalytics>('analytics', matchId, profile)
    analytics.set(profile, resource)
  }
  return resource
}

function dropUnused() {
  const unused = [...entries]
    .filter(([, entry]) => resourcesOf(entry).every(resource => !resource.readers))
    .toSorted(([, left], [, right]) => right.usedAt - left.usedAt)
  for (const [matchId, entry] of unused) {
    // See above: the annotation page always starts from the server.
    for (const profile of ['annotation', 'full'] as const) {
      entry.states.get(profile)?.dispose()
      entry.states.delete(profile)
    }
    if (!resourcesOf(entry).length) entries.delete(matchId)
  }
  for (const [matchId, entry] of unused.filter(([id]) => entries.has(id)).slice(KEPT_MATCHES)) {
    for (const resource of resourcesOf(entry)) resource.dispose()
    entries.delete(matchId)
  }
}

let listening = false
function listen() {
  if (listening) return
  listening = true
  startDataSaver()
  window.addEventListener('vollyai:match-state-invalidated', event => {
    const matchId = (event as CustomEvent<{ match_id?: string }>).detail?.match_id
    const entry = matchId ? entries.get(matchId) : undefined
    if (entry) for (const resource of resourcesOf(entry)) resource.invalidate()
  })
}

/** On logout, and when somebody else logs in at this device. */
export function clearMatchStore() {
  epoch += 1
  for (const [matchId, entry] of entries) {
    if (resourcesOf(entry).some(item => item.readers)) {
      for (const item of resourcesOf(entry)) item.forget()
      continue
    }
    for (const item of resourcesOf(entry)) item.dispose()
    entries.delete(matchId)
  }
  return clearAnswers()
}

function useResource<T>(
  resource: ComputedRef<SharedResource<T>>,
  /** Shown until this resource has its own answer. */
  substitute: () => T | null,
  refreshIntervalMs: number,
) {
  let leave: (() => void) | null = null
  onMounted(() => {
    listen()
    watch(
      resource,
      next => {
        leave?.()
        leave = next.subscribe(refreshIntervalMs)
        dropUnused()
      },
      { immediate: true, flush: 'sync' },
    )
  })
  onUnmounted(() => {
    leave?.()
    leave = null
    dropUnused()
  })
  const data = computed(() => resource.value.data.value ?? substitute())
  return {
    data,
    pending: computed(() => resource.value.pending.value && data.value === null),
    refreshing: computed(() => resource.value.refreshing.value),
    error: computed(() => resource.value.error.value),
    lastUpdatedAt: computed(() => resource.value.lastUpdatedAt.value),
    refresh: () => resource.value.refresh(),
  }
}

/** The server renders these pages without data; it must not keep anything between visitors. */
const kept = typeof window !== 'undefined'

export function useMatchStateResource(
  matchId: MaybeRefOrGetter<string>,
  options: { refreshIntervalMs?: number; profile?: CoachStateProfile } = {},
) {
  const profile = options.profile ?? 'coach'
  return useResource(
    computed(() =>
      kept
        ? stateResource(toValue(matchId), profile)
        : createResource<CoachMatchState>('state', toValue(matchId), profile),
    ),
    () => null,
    options.refreshIntervalMs ?? 2_000,
  )
}

export function useMatchAnalyticsResource(
  matchId: MaybeRefOrGetter<string>,
  options: { refreshIntervalMs?: number; profile?: CoachAnalyticsProfile } = {},
) {
  const profile = options.profile ?? 'tracks'
  const other = profile === 'tracks' ? 'summary' : 'tracks'
  return useResource(
    computed(() =>
      kept
        ? analyticsResource(toValue(matchId), profile)
        : createResource<CoachMatchAnalytics>('analytics', toValue(matchId), profile),
    ),
    // The other pages' answer has the same figures; only the track list differs.
    () => (kept ? (entries.get(toValue(matchId))?.analytics.get(other)?.data.value ?? null) : null),
    options.refreshIntervalMs ?? 2_000,
  )
}

/**
 * For a press on a match: the page then opens with its data on the way or already here. Name the
 * analytics profile only when the page that opens uses the same one.
 */
export function prefetchMatch(matchId: string, analytics?: CoachAnalyticsProfile) {
  if (!kept) return
  listen()
  const leave = [stateResource(matchId, 'coach').subscribe(0)]
  if (analytics) leave.push(analyticsResource(matchId, analytics).subscribe(0))
  setTimeout(() => {
    for (const stop of leave) stop()
    dropUnused()
  }, 15_000)
}

/** Everything known about one match in this tab; both parts share their data with other pages. */
export function useMatchStore(
  matchId: MaybeRefOrGetter<string>,
  options: { analytics?: CoachAnalyticsProfile } = {},
) {
  return {
    state: useMatchStateResource(matchId),
    analytics: useMatchAnalyticsResource(matchId, { profile: options.analytics ?? 'summary' }),
  }
}
