import { netHealth } from '../lib/app/netHealth'
import { isProtectedPath, needsLogin } from '../utils/app/authBoundary'

/** On a slow line the page opens after this and the check goes on behind it. */
const LONGEST_WAIT_MS = 1_200
/** This device was logged in last time, so its stored pages may appear while the check runs. */
const KNOWN_DEVICE_WAIT_MS = 800
let checking = false

export default defineNuxtRouteMiddleware(async to => {
  if (!isProtectedPath(to.path) || import.meta.server) return
  const state = useViewerState()
  if (state.viewer.value) return
  const login = (path: string) => ({
    path: '/login',
    query: { auth: 'required', redirect: path },
  })
  const loggedOut = () => needsLogin(state.viewer.value, state.checked.value, state.error.value)

  // After a check without an answer the next page does not wait again.
  const wait =
    state.error.value && !needsLogin(null, true, state.error.value)
      ? 0
      : hasRememberedViewer()
        ? KNOWN_DEVICE_WAIT_MS
        : LONGEST_WAIT_MS
  // The page asks for the same data, so on a slow line it need not wait for the login check first.
  if (/^\/(matches|director|stage)\//.test(to.path) && typeof to.params.matchId === 'string')
    prefetchMatch(to.params.matchId)
  let answered = false
  const check = state.refresh().then(() => {
    answered = true
  })
  await Promise.race([check, new Promise(resolve => setTimeout(resolve, wait))])
  if (state.viewer.value) return
  if (answered && loggedOut()) return navigateTo(login(to.fullPath))

  if (checking) return
  checking = true
  const router = useRouter()
  const stopRecovery = netHealth.onRecover(() => void settle())
  async function settle() {
    if (!state.viewer.value) await state.refresh()
    if (!state.viewer.value && !loggedOut()) return
    stopRecovery()
    checking = false
    const { path, fullPath } = router.currentRoute.value
    if (!state.viewer.value && isProtectedPath(path)) await router.replace(login(fullPath))
  }
  void check.then(settle)
})
