import { ref } from 'vue'

/** A new version that takes longer than this is loaded with the next start of the page. */
const PATIENCE_MS = 6_000

type Workers = Pick<
  ServiceWorkerContainer,
  'getRegistration' | 'addEventListener' | 'removeEventListener'
>

/**
 * Brings the new version and loads the page again. The plugin leaves that to a page which the old
 * version controls; a page that was opened by a forced reload has no such version, and there its
 * button did nothing.
 */
export function useAppUpdate(
  workers: () => Workers | undefined = () => navigator.serviceWorker,
  reload: () => void = () => window.location.reload(),
) {
  const updating = ref(false)
  async function update() {
    if (updating.value) return
    updating.value = true
    const container = workers()
    let done = false
    const finish = () => {
      if (done) return
      done = true
      container?.removeEventListener('controllerchange', finish)
      reload()
    }
    setTimeout(finish, PATIENCE_MS)
    const waiting = await container
      ?.getRegistration()
      .then(registration => registration?.waiting)
      .catch(() => null)
    // Another tab has taken it already, so it is only this page that is old.
    if (!waiting) return finish()
    container?.addEventListener('controllerchange', finish)
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') finish()
    })
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }
  return { updating, update }
}
