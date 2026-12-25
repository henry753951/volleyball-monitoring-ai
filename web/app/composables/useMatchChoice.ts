import { onMounted, ref, watch, type Ref } from 'vue'
import type { LocationQueryRaw } from 'vue-router'

/** What was chosen last in this tab, by match and name, so another page can start with it. */
const remembered = new Map<string, string>()
/** Choices made in the same tick go into one address. */
let waiting: { path: string; changes: Record<string, string | null> } | null = null

export function withChoices(
  query: LocationQueryRaw,
  changes: Record<string, string | null>,
): LocationQueryRaw {
  const next = { ...query }
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) delete next[name]
    else next[name] = value
  }
  return next
}

/**
 * A choice of the coach (set, filter, player) that belongs in the address: a reload, a link and the
 * way back all show it again. `null` is "nothing chosen" and leaves the address clean. A page that
 * opens without it starts with the last choice for this match, unless `recall` is off: a link that
 * names something else of the page means that, not what was chosen before.
 */
export function useMatchChoice(
  name: string,
  valid: (value: string) => boolean = () => true,
  { recall = true } = {},
) {
  const route = useRoute()
  const router = useRouter()
  const { path } = route
  const key = `${String(route.params.matchId)}:${name}`
  const read = (value: unknown) => {
    const text = Array.isArray(value) ? value[0] : value
    return typeof text === 'string' && valid(text) ? text : null
  }
  if (!recall) remembered.delete(key)
  const choice = ref(read(route.query[name]) ?? remembered.get(key) ?? null) as Ref<string | null>

  function write(value: string | null) {
    if (waiting?.path === path) {
      waiting.changes[name] = value
      return
    }
    const mine = { path, changes: { [name]: value } }
    waiting = mine
    queueMicrotask(() => {
      if (waiting === mine) waiting = null
      const current = router.currentRoute.value
      // The page may have been left in the meantime.
      if (current.path !== path) return
      void router.replace({ query: withChoices(current.query, mine.changes), hash: current.hash })
    })
  }
  onMounted(() => {
    if (choice.value !== null && read(route.query[name]) === null) write(choice.value)
  })
  watch(
    choice,
    value => {
      if (value === null) remembered.delete(key)
      else remembered.set(key, value)
      if (value !== read(route.query[name])) write(value)
    },
    { flush: 'sync' },
  )
  watch(
    () => read(route.query[name]),
    value => {
      if (route.path === path) choice.value = value
    },
  )
  if (choice.value !== null) remembered.set(key, choice.value)
  return choice
}
