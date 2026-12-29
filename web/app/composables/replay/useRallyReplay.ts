import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { createCoachDomainClient, type CoachRallyReplay } from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'
import { netHealth } from '~/lib/app/netHealth'

const KEPT = 12
const RETRY_MS = [2_000, 4_000, 8_000, 15_000]
/** Stepping through a set goes back and forth, so the last rallies stay in memory. */
const answers = new Map<string, CoachRallyReplay>()
const asked = new Map<string, Promise<CoachRallyReplay | null>>()

function ask(id: string) {
  const running = asked.get(id)
  if (running) return running
  const answer = createCoachDomainClient(createGraphQLTransport('/graphql'))
    .rallyReplay(id)
    .then(replay => {
      answers.delete(id)
      if (replay) answers.set(id, replay)
      if (answers.size > KEPT) answers.delete(answers.keys().next().value!)
      return replay
    })
    .finally(() => asked.delete(id))
  asked.set(id, answer)
  return answer
}

/** The next rally then opens without waiting. A failure does not matter here. */
export function prefetchRallyReplay(id: string | null) {
  if (id && !answers.has(id)) void ask(id).catch(() => undefined)
}

/**
 * One rally with its touches and routes: what is known at once, then the present answer. A failure
 * keeps what is there and is tried again by itself. `edition` says that there is something new, see
 * `rallyEdition`.
 */
export function useRallyReplay(rallyId: Readonly<Ref<string | null>>, edition?: () => string) {
  const replay = shallowRef<CoachRallyReplay | null>(null)
  const pending = ref(rallyId.value !== null)
  const error = shallowRef<Error | null>(null)
  let generation = 0
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function load() {
    clearTimeout(timer)
    const current = ++generation
    const id = rallyId.value
    pending.value = id !== null
    if (id === null) return
    try {
      const answer = await ask(id)
      if (current !== generation) return
      failures = 0
      error.value = null
      // The same answer keeps its object, so a refresh does not redraw a running replay.
      if (JSON.stringify(answer) !== JSON.stringify(replay.value)) replay.value = answer
    } catch (cause) {
      if (current !== generation) return
      error.value = cause instanceof Error ? cause : new Error('回合讀不到')
      timer = setTimeout(() => void load(), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)])
      failures += 1
    } finally {
      if (current === generation) pending.value = false
    }
  }

  /** After a change of this rally: an answer that was on its way before it is no use. */
  async function reload() {
    const id = rallyId.value
    const running = id !== null && asked.get(id)
    if (running) await running.catch(() => undefined)
    if (id === rallyId.value) await load()
  }

  watch(
    rallyId,
    id => {
      replay.value = (id !== null && answers.get(id)) || null
      error.value = null
      failures = 0
      if (typeof window !== 'undefined') void load()
    },
    { immediate: true },
  )
  watch(
    () => [rallyId.value, edition?.()] as const,
    ([id], [before]) => {
      if (id !== null && id === before) void reload()
    },
  )
  const stopRecovery = netHealth.onRecover(() => {
    if (error.value) void load()
  })
  onScopeDispose(() => {
    generation += 1
    clearTimeout(timer)
    stopRecovery()
  })
  return { replay, pending, error, retry: () => void load(), reload }
}
