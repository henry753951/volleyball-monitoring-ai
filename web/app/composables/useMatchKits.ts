import { onScopeDispose, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { DEFAULT_COLORS, parseStageCue, stageChannelName, type TeamColors } from '~/lib/stageLink'

/** The colours the director chose for this match on this computer; elsewhere the usual two. */
export function storedKits(matchId: string): TeamColors {
  try {
    const cue: unknown = JSON.parse(localStorage.getItem(stageChannelName(matchId)) ?? 'null')
    return parseStageCue(cue)?.colors ?? DEFAULT_COLORS
  } catch {
    return DEFAULT_COLORS
  }
}

const kits = shallowRef<TeamColors>(DEFAULT_COLORS)
/** The colours of the two teams on the coach pages, for canvas; CSS uses `--home` and `--away`. */
export const matchKits = readonly(kits)

/**
 * Puts them on the document, so that dialogs and menus under <body> have them too. The desk and
 * the big screen set their own.
 */
export function useMatchKits(matchId: MaybeRefOrGetter<string>) {
  if (typeof window === 'undefined') return
  const { style } = document.documentElement
  function show(id: string) {
    const next = id ? storedKits(id) : DEFAULT_COLORS
    if (next.home === kits.value.home && next.away === kits.value.away) return
    kits.value = next
    for (const side of ['home', 'away'] as const)
      if (next[side] === DEFAULT_COLORS[side]) style.removeProperty(`--${side}`)
      else style.setProperty(`--${side}`, next[side])
  }
  // The desk in another window changes them while this page is open.
  const onStorage = (event: StorageEvent) => {
    const id = toValue(matchId)
    if (event.key === stageChannelName(id)) show(id)
  }
  window.addEventListener('storage', onStorage)
  watch(() => toValue(matchId), show, { immediate: true })
  onScopeDispose(() => {
    window.removeEventListener('storage', onStorage)
    show('')
  })
}
