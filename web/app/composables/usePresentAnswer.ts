import { computed, type Ref } from 'vue'

/** Two pages that open one after the other share an answer. */
const SHARED_MS = 5_000

/**
 * True once the server has answered in this visit. Before that a page may show the copy of an
 * earlier visit, and what differs from it afterwards is not news.
 */
export function usePresentAnswer(lastUpdatedAt: Readonly<Ref<Date | null>>) {
  const openedAt = Date.now()
  return computed(() => (lastUpdatedAt.value?.getTime() ?? 0) > openedAt - SHARED_MS)
}
