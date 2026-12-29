import { onBeforeUnmount, watch, type Ref } from 'vue'

const positions = new Map<string, number>()

/**
 * The pages scroll inside themselves, so the router cannot bring the place back. Put the ref on the
 * element that appears together with its content.
 */
export function useKeptScroll(key: string, element: Readonly<Ref<HTMLElement | null>>) {
  let watched: HTMLElement | null = null
  const note = () => {
    if (watched) positions.set(key, watched.scrollTop)
  }
  watch(
    element,
    next => {
      watched?.removeEventListener('scroll', note)
      watched = next
      if (!next) return
      // While the old page fades out the new one waits outside the document and cannot scroll.
      const restore = () => {
        if (watched !== next) return
        if (!next.isConnected) {
          requestAnimationFrame(restore)
          return
        }
        next.scrollTop = positions.get(key) ?? 0
        next.addEventListener('scroll', note, { passive: true })
      }
      restore()
    },
    { flush: 'post' },
  )
  onBeforeUnmount(() => {
    watched?.removeEventListener('scroll', note)
    watched = null
  })
}
