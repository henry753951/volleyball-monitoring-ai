import { useIntervalFn } from '@vueuse/core'
import { ref, shallowRef, watch } from 'vue'
import type { RallyStory } from '~/utils/match/rallyStory'

/**
 * Counts the seconds down between two answers of the server. A new estimate may be longer; then
 * the count holds for a moment instead of jumping back.
 */
export function useWorkClock(stories: () => readonly RallyStory[]) {
  const now = ref(0)
  const ends = shallowRef(new Map<string, { at: number; total: number }>())
  watch(
    stories,
    list => {
      const at = performance.now()
      now.value = at
      const next = new Map<string, { at: number; total: number }>()
      for (const { rallyId, work } of list) {
        if (work?.left_s == null) continue
        const end = at + work.left_s * 1_000
        const total = Math.max(work.total_s ?? work.left_s, work.left_s) * 1_000
        const before = ends.value.get(rallyId)
        next.set(rallyId, {
          at: end,
          // The bar never runs back, so a longer estimate only slows it down.
          total: before
            ? Math.max(total, (before.total * (end - at)) / Math.max(1, before.at - at))
            : total,
        })
      }
      ends.value = next
    },
    { immediate: true },
  )
  const { pause, resume } = useIntervalFn(() => (now.value = performance.now()), 1_000, {
    immediate: false,
  })
  watch(ends, value => (value.size ? resume() : pause()), { immediate: true })

  function left(rallyId: string) {
    const end = ends.value.get(rallyId)
    return end ? Math.max(0, Math.round((end.at - now.value) / 1_000)) : null
  }
  /** Shares of the work that are done; it stops short of the end until the result is there. */
  function done(rallyId: string) {
    const end = ends.value.get(rallyId)
    return end ? Math.min(0.96, Math.max(0.03, 1 - (end.at - now.value) / end.total)) : null
  }
  return { left, done }
}
/** 「約 40 秒」; in steps, because it is an estimate. */
export function aboutSeconds(seconds: number | null) {
  if (seconds === null) return ''
  if (seconds <= 5) return '快好了'
  if (seconds < 60) return `約 ${Math.ceil(seconds / 5) * 5} 秒`
  const minutes = Math.round(seconds / 30) / 2
  return `約 ${minutes} 分`
}
