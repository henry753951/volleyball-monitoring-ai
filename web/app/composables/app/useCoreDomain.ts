import {
  createCoreDomainClient,
  createGraphQLTransport,
  GraphQLRequestError,
  readableReadError,
  type CreateMatchSetupInput,
  type Match,
  type Viewer,
} from '~/lib/app/coreDomain'
import { clearAnswers, readAnswer, writeAnswer } from '~/lib/app/answerStorage'
import { netHealth, retryDelay } from '~/lib/app/netHealth'
import { noteRead, noteReadFailure } from '~/lib/app/readState'
import { isUnauthenticated } from '~/utils/app/authBoundary'
import { clearClips } from '../media/useClipStore'
import { clearMatchStore } from '../match/useMatchStore'

export function useCoreDomain() {
  const config = useRuntimeConfig()
  const client = createCoreDomainClient(createGraphQLTransport(config.public.graphqlPath))
  return client
}

const VIEWER_KEY = 'vollyai-viewer'
let viewerRequest: Promise<Viewer | null> | null = null

/** True from a login on this device until its logout, also when the session has ended since. */
export function hasRememberedViewer() {
  try {
    return import.meta.client && localStorage.getItem(VIEWER_KEY) !== null
  } catch {
    return false
  }
}

/** What the device keeps of a match belongs to one person. */
async function keepOnlyFor(viewerId: string | null, forgetMatches: () => void) {
  if (import.meta.server) return
  try {
    const last = localStorage.getItem(VIEWER_KEY)
    if (viewerId === last) return
    if (viewerId) localStorage.setItem(VIEWER_KEY, viewerId)
    else localStorage.removeItem(VIEWER_KEY)
    if (last === null) {
      // Whose answers are left here is not known. What this tab has loaded is of the new person.
      await clearAnswers()
      return
    }
  } catch {
    /* Without storage there is nothing from an earlier visit either. */
  }
  forgetMatches()
  await Promise.all([clearMatchStore(), clearClips()])
}

export function useViewerState() {
  const { forget } = useMatchList()
  const viewer = useState<Viewer | null>('core-viewer', () => null)
  const pending = useState('core-viewer-pending', () => false)
  const error = useState<Error | null>('core-viewer-error', () => null)
  const checked = useState('core-viewer-checked', () => false)

  const load = async () => {
    pending.value = true
    try {
      const next = await useCoreDomain().viewer()
      viewer.value = next
      error.value = null
      await keepOnlyFor(next?.id ?? null, forget)
      return next
    } catch (cause) {
      // A dead line does not log anybody out; only the server's own answer does.
      if (isUnauthenticated(cause)) {
        viewer.value = null
        await keepOnlyFor(null, forget)
      }
      error.value = cause instanceof GraphQLRequestError ? cause : readableReadError(cause)
      return null
    } finally {
      checked.value = true
      pending.value = false
    }
  }

  const refresh = () => {
    if (import.meta.server) return load()
    viewerRequest ??= load().finally(() => {
      viewerRequest = null
    })
    return viewerRequest
  }

  const clear = () => {
    viewer.value = null
    checked.value = true
    error.value = null
    void keepOnlyFor(null, forget)
  }

  return {
    viewer: readonly(viewer),
    pending: readonly(pending),
    error: readonly(error),
    checked: readonly(checked),
    clear,
    refresh,
  }
}

const MATCHES_KEY = 'matches'
let matchesRequest: Promise<void> | null = null
let matchesAgain = false
/** Moves on logout, so that an answer still on its way does not bring the list back. */
let matchesOwner = 0

function useMatchList() {
  const matches = useState<Match[]>('core-matches', () => [])
  const pending = useState('core-matches-pending', () => false)
  const error = useState<Error | null>('core-matches-error', () => null)
  const loaded = useState('core-matches-loaded', () => false)
  const lastUpdatedAt = useState<number | null>('core-matches-at', () => null)
  function forget() {
    matchesOwner += 1
    matchesRequest = null
    matchesAgain = false
    matches.value = []
    pending.value = loaded.value = false
    error.value = lastUpdatedAt.value = null
  }
  return { matches, pending, error, loaded, lastUpdatedAt, forget }
}

export function useMatches() {
  const { matches, pending, error, loaded, lastUpdatedAt } = useMatchList()

  function show(list: Match[], at: number) {
    // The same list must not draw every row again.
    if (!loaded.value || JSON.stringify(list) !== JSON.stringify(matches.value))
      matches.value = list
    lastUpdatedAt.value = at
    loaded.value = true
  }

  async function restore() {
    const owner = matchesOwner
    const stored = await readAnswer(MATCHES_KEY)
    if (!stored || loaded.value || owner !== matchesOwner) return
    try {
      show(JSON.parse(stored.text) as Match[], stored.at)
    } catch {
      /* An unreadable copy is no copy. */
    }
  }

  async function load() {
    const owner = matchesOwner
    pending.value = true
    try {
      do {
        matchesAgain = false
        try {
          const list = await useCoreDomain().matches()
          if (owner !== matchesOwner) return
          const at = Date.now()
          show(list, at)
          error.value = null
          netHealth.noteData(at)
          noteRead()
          void writeAnswer(MATCHES_KEY, JSON.stringify(list), at)
        } catch (cause) {
          if (owner !== matchesOwner) return
          noteReadFailure(cause)
          error.value = readableReadError(cause)
        }
      } while (matchesAgain)
    } finally {
      if (owner === matchesOwner) {
        pending.value = false
        matchesRequest = null
      }
    }
  }

  /** Keeps the list that is there until a new one arrives. */
  const refresh = () => {
    if (matchesRequest) {
      // The caller may have changed something after the running request started.
      matchesAgain = true
      return matchesRequest
    }
    if (!loaded.value) void restore()
    matchesRequest = load()
    return matchesRequest
  }

  /** Call in setup: follows new and starting matches while the page is visible. */
  const keepFresh = (intervalMs = 20_000) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let left = false
    let failures = 0
    let stopRecovery: (() => void) | undefined
    const visible = () => document.visibilityState !== 'hidden'
    async function run() {
      clearTimeout(timer)
      if (!matchesRequest) await refresh()
      else await matchesRequest
      failures = error.value ? failures + 1 : 0
      plan()
    }
    function plan() {
      clearTimeout(timer)
      if (left || !visible()) return
      timer = setTimeout(() => void run(), failures ? retryDelay(failures) : intervalMs)
    }
    const onVisible = () => (visible() ? void run() : clearTimeout(timer))
    onMounted(() => {
      void run()
      document.addEventListener('visibilitychange', onVisible)
      stopRecovery = netHealth.onRecover(() => {
        if (failures) void run()
      })
    })
    onUnmounted(() => {
      left = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      stopRecovery?.()
    })
  }

  return {
    matches: readonly(matches),
    pending: readonly(pending),
    error: readonly(error),
    loaded: readonly(loaded),
    lastUpdatedAt: readonly(lastUpdatedAt),
    refresh,
    keepFresh,
  }
}

export function useCreateMatchSetup() {
  const pending = ref(false)
  const error = ref<Error | null>(null)
  const create = async (input: CreateMatchSetupInput) => {
    if (pending.value) throw new Error('請等待目前的建立作業完成')
    pending.value = true
    error.value = null
    try {
      return await useCoreDomain().createMatchSetup(input)
    } catch (cause) {
      error.value = cause instanceof Error ? cause : new Error('建立場次失敗')
      throw error.value
    } finally {
      pending.value = false
    }
  }
  return { pending: readonly(pending), error: readonly(error), create }
}
