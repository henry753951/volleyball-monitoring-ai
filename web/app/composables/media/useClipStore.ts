import {
  computed,
  effectScope,
  getCurrentScope,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue'
import { createCacheClips, createMemoryClips } from '~/lib/media/clipStorage'
import {
  createClipStore,
  isStorableClip,
  type ClipAnnouncement,
  type ClipPriority,
  type ClipState,
  type ClipStore,
} from '~/lib/media/clipStore'
import { dataSaverActive, startDataSaver } from '../app/useDataSaver'

/** Reading from the device takes a few milliseconds. Longer than this and the network plays it. */
const DEVICE_MS = 250
/** A download that is nearly complete is quicker than a new start. */
const NEARLY_MS = 700

let instance: ClipStore | null = null
/** The same store for templates; set a moment later, so that reading a status never writes. */
const store = shallowRef<ClipStore | null>(null)

function createBrowserStore() {
  startDataSaver()
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('vollyai-clips')
  const created = createClipStore({
    storage: typeof caches === 'undefined' ? createMemoryClips() : createCacheClips(),
    saver: () => dataSaverActive.value,
    online: () => navigator.onLine !== false,
    announce: message => channel?.postMessage(message),
    ...('locks' in navigator && typeof caches !== 'undefined'
      ? {
          lock: async (url: string, signal: AbortSignal, work: () => Promise<void>) => {
            await navigator.locks.request(`vollyai-clip:${url}`, { signal }, work)
          },
        }
      : {}),
  })
  channel?.addEventListener('message', event => created.hear(event.data as ClipAnnouncement))
  // Outlives the page that asked first.
  effectScope(true).run(() => watch(dataSaverActive, () => created.pump()))
  return created
}

function clipStore() {
  if (typeof window === 'undefined') return null
  if (!instance) {
    instance = createBrowserStore()
    queueMicrotask(() => {
      store.value = instance
    })
  }
  return instance
}

/** Loads whole clips onto this device: what is taken now, what comes next, what may come soon. */
export function prefetchClips(urls: string[], priority: ClipPriority) {
  if (urls.length) clipStore()?.prefetch(urls, priority)
}

const holders = new Map<string, number>()
/**
 * Loads the clip of a scene that is likely to come soon. Call the answer when the scene has gone:
 * its clip then no longer stands in front of the next one.
 */
export function holdClip(url: string) {
  const clips = clipStore()
  if (!clips) return () => undefined
  holders.set(url, (holders.get(url) ?? 0) + 1)
  clips.prefetch([url], 'next')
  return () => {
    const left = (holders.get(url) ?? 1) - 1
    if (left > 0) {
      holders.set(url, left)
      return
    }
    holders.delete(url)
    clips.demote(url)
  }
}

/** The live picture on air is short of data, so clips for later leave it the line. */
export function yieldToLive(short: boolean) {
  if (instance || short) clipStore()?.yieldToLive(short)
}

export const clipQueue = reactive({
  loading: computed(() => store.value?.queue.loading ?? 0),
  ready: computed(() => store.value?.queue.ready ?? 0),
  waiting: computed(() => store.value?.queue.waiting ?? 0),
  bytesPerSecond: computed(() => store.value?.queue.bytesPerSecond ?? 0),
})

/** The state of a clip without a player, for example in a list. Reactive when read in a template. */
export function clipStatus(url: string | null) {
  const status = url ? clipStore()?.status(url) : undefined
  return status ?? { state: 'idle' as const, progress: 0 }
}

/** On logout. */
export async function clearClips() {
  if (typeof window === 'undefined') return
  await (instance ? instance.clear() : clearStoredClips())
}
async function clearStoredClips() {
  if (typeof caches === 'undefined') return
  await createCacheClips()
    .clear()
    .catch(() => undefined)
}

/**
 * The best source for a player: the clip on this device, otherwise its normal address. `src` changes
 * only with the address or on `reload`, so a download that ends never restarts a running picture.
 */
export function useClipSource(url: MaybeRefOrGetter<string | null>): {
  src: Ref<string | null>
  progress: Ref<number>
  state: Ref<ClipState>
  /** The player has the clip from this device, not from the network. */
  onDevice: Ref<boolean>
  /**
   * After an error in the player. Safari sometimes fails once on a good copy on the device, so it is
   * read a second time; then the normal address takes over, unless there is no line. Otherwise it
   * takes the stored clip if that has arrived meanwhile.
   * When `src` stays the same, the player still has to call `load()`.
   */
  reload: () => void
} {
  const src = ref<string | null>(null)
  const attempt = ref(0)
  const onDevice = computed(() => src.value?.startsWith('blob:') ?? false)
  /** The address whose copy on the device could not be read. */
  let unreadable: string | null = null
  let unread: { url: string | null; times: number } = { url: null, times: 0 }
  let leave: (() => void) | null = null
  const drop = () => {
    leave?.()
    leave = null
  }

  watch(
    [() => toValue(url), attempt],
    async ([address], _old, onCleanup) => {
      let current = true
      onCleanup(() => {
        current = false
      })
      drop()
      const clips = clipStore()
      if (!clips || !address) {
        src.value = null
        return
      }
      if (!isStorableClip(address)) {
        src.value = address
        return
      }
      const nearly = clips.remainingMs(address) < NEARLY_MS
      if (unreadable !== address && (nearly || clips.mayHave(address))) {
        // The clip before must not play on while the device is asked.
        src.value = null
        const taking = (nearly ? clips.finished(address) : Promise.resolve()).then(() =>
          clips.acquire(address),
        )
        const local = await Promise.race([
          taking,
          new Promise<undefined>(resolve =>
            setTimeout(resolve, nearly ? NEARLY_MS + DEVICE_MS : DEVICE_MS),
          ),
        ])
        // Too late or no longer wanted: give it back when it comes.
        if (!current || local === undefined)
          void taking.then(late => late && clips.release(address))
        if (!current) return
        if (local) {
          leave = () => clips.release(address)
          src.value = local
          return
        }
      }
      leave = clips.stream(address)
      src.value = address
    },
    { immediate: true },
  )
  if (getCurrentScope()) onScopeDispose(drop)

  const status = computed(() => clipStatus(toValue(url)))
  return {
    src,
    progress: computed(() => status.value.progress) as Ref<number>,
    state: computed(() => status.value.state) as Ref<ClipState>,
    onDevice,
    reload: () => {
      if (onDevice.value) {
        const address = toValue(url)
        unread = {
          url: address,
          times: unread.url === address ? unread.times + 1 : 1,
        }
        if (unread.times > 1 && navigator.onLine !== false) unreadable = address
      }
      attempt.value += 1
    },
  }
}
