import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { createCoachDomainClient, type CoachRallyReplay } from '~/lib/coach/coachDomain'
import { createGraphQLTransport } from '~/lib/app/coreDomain'

const RETRY_MS = [0, 1_500, 5_000, 15_000]
const KEPT = 12
/** A rally is asked for when it is prepared, on air and in a reel; the answer is the same. */
const answers = new Map<string, CoachRallyReplay>()
const asked = new Map<string, Promise<CoachRallyReplay | null>>()

function ask(id: string) {
  const running = asked.get(id)
  if (running) return running
  const answer = createCoachDomainClient(createGraphQLTransport('/graphql'))
    .rallyReplay(id)
    .catch(() => null)
    .finally(() => asked.delete(id))
  asked.set(id, answer)
  return answer
}

/**
 * The touches and the player tracks of one rally. The picture plays without them. When `edition`
 * changes there is something new, see `rallyEdition`.
 */
export function useStageReplay(rallyId: () => string | null, edition: () => string = () => '') {
  const replay = shallowRef<CoachRallyReplay | null>(null)
  let generation = 0
  watch(
    [rallyId, edition] as const,
    async ([id], [before]) => {
      const current = ++generation
      if (id !== before) replay.value = (id && answers.get(id)) || null
      if (!id) return
      // Asked before the news came, it does not know them.
      if (id === before) await asked.get(id)
      if (current !== generation) return
      // What is known is shown at once; a name may have been corrected since.
      for (const wait of RETRY_MS) {
        if (wait) await new Promise(resolve => setTimeout(resolve, wait))
        if (current !== generation) return
        const answer = await ask(id)
        if (current !== generation) return
        if (!answer) continue
        if (answer.analysis) answers.set(id, answer)
        if (answers.size > KEPT) answers.delete(answers.keys().next().value!)
        if (JSON.stringify(answer) !== JSON.stringify(replay.value)) replay.value = answer
        return
      }
    },
    { immediate: true },
  )
  onBeforeUnmount(() => (generation += 1))
  return replay
}
