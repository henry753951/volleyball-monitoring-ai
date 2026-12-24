import { toast } from 'vue-sonner'

/** After the page itself has loaded its data. */
const PRELOAD_AFTER_MS = 2_500
const ANSWER_WITHIN_MS = 4_000
/** What is one press away from every page of a match, the desk included. */
const NEARBY = [
  '/director/x',
  '/matches/x/live',
  '/matches/x/rallies',
  '/matches/x/players',
  '/matches/x/stats',
  '/matches/x/replay/x',
  '/',
]

/** False only when the line refuses; a slow one may still bring the page. */
async function lineWorks() {
  try {
    await fetch('/icons/pwa-192.png', {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    })
    return true
  } catch (cause) {
    return cause instanceof DOMException && cause.name === 'TimeoutError'
  }
}

/**
 * The desk and the match pages must open while the line is down, so their code is loaded ahead.
 * Code that failed to load once is a trap: the bundler never asks for the same stylesheet again,
 * and the page would open without it. Such a page is opened with a full load instead.
 */
export default defineNuxtPlugin(() => {
  const router = useRouter()
  /** By the pattern of the route, for example `/director/:matchId()`. */
  const loaded = new Set<string>()
  let broken = false
  let timer: ReturnType<typeof setTimeout> | undefined
  window.addEventListener('vite:preloadError', () => {
    broken = true
  })
  const pattern = (route: { matched: readonly { path: string }[] }) => route.matched.at(-1)?.path

  async function preload() {
    for (const path of NEARBY) {
      const route = router.resolve(path)
      const key = pattern(route)
      if (!key || loaded.has(key) || broken) continue
      try {
        for (const { components } of route.matched) {
          const page = components?.default as unknown
          if (typeof page === 'function') await page()
        }
        if (!broken) loaded.add(key)
      } catch {
        return
      }
    }
  }

  router.beforeEach(async (to, from) => {
    const key = pattern(to)
    if (!from.matched.length || !key || loaded.has(key) || key === pattern(from)) return true
    if (!(await lineWorks())) {
      toast.error('沒有網路，連上後再按一次。', { id: 'page-offline' })
      return false
    }
    if (!broken) return true
    window.location.assign(router.resolve(to.fullPath).href)
    return false
  })
  router.afterEach((to, _from, failure) => {
    const key = pattern(to)
    if (failure || !key) return
    if (!broken) loaded.add(key)
    clearTimeout(timer)
    if (/^\/(matches|director)\//.test(to.path))
      timer = setTimeout(() => void preload(), PRELOAD_AFTER_MS)
  })
})
