import { useRafFn } from '@vueuse/core'
import { watch, type Ref } from 'vue'
import type { HitWindowTarget } from './useHitEditor'

type Place = { x: number; y: number }
const GLIDE_MS = 180
/** The timeline moves by itself after a choice; only a dot that stays away is gone. */
const GONE_MS = 220

const ease = (share: number) => 1 - (1 - share) ** 3

/**
 * What the window of a hit points at: the dot on the timeline, wherever that moves, or the place
 * where somebody was clicked. Once the dot has left the view, the window has nothing to point at.
 */
export function useHitAnchor(options: {
  target: Readonly<Ref<HitWindowTarget | null>>
  /** Where the dot is now; null when it is not in view. */
  placeOfHit: (hitId: string) => Place | null
  onGone: () => void
}) {
  const now = () => performance.now()
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  let last: Place = { x: 0, y: 0 }
  let from: { place: Place; at: number } | null = null
  let seen = false
  let goneSince: number | null = null

  function dot() {
    const open = options.target.value
    if (open?.about === 'hit') return options.placeOfHit(open.hitId)
    return open ? { x: open.x, y: open.y } : null
  }
  /** From one hit to the next the window glides instead of jumping. */
  function place(): Place {
    const to = dot() ?? last
    const share = from ? Math.min(1, (now() - from.at) / GLIDE_MS) : 1
    if (!from || share >= 1) {
      from = null
      return (last = to)
    }
    const left = 1 - ease(share)
    return {
      x: to.x + (from.place.x - to.x) * left,
      y: to.y + (from.place.y - to.y) * left,
    }
  }

  watch(
    options.target,
    (next, before) => {
      seen = false
      goneSince = null
      if (!next) return
      from = before && !still() ? { place: last, at: now() } : null
      if (!before) last = { x: next.x, y: next.y }
    },
    { flush: 'sync' },
  )
  useRafFn(() => {
    if (options.target.value?.about !== 'hit') return
    if (dot()) {
      seen = true
      goneSince = null
    } else if (seen) {
      goneSince ??= now()
      if (now() - goneSince >= GONE_MS) options.onGone()
    }
  })

  return {
    getBoundingClientRect() {
      const { x, y } = place()
      return { x, y, left: x, right: x, top: y, bottom: y, width: 0, height: 0 } as DOMRect
    },
  }
}
