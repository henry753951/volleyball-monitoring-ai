import type { LocationQuery, RouteLocationNormalizedLoaded } from 'vue-router'

const SECTIONS = ['live', 'players', 'stats']

function first(value: LocationQuery[string] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

/** Where the arrow in the bar goes: the list of matches, or the page a replay was opened from. */
export function barParent(route: Pick<RouteLocationNormalizedLoaded, 'path' | 'query'>): {
  path: string
  query?: Record<string, string>
} {
  const [, , matchId, section, rallyId] = route.path.split('/')
  if (section !== 'replay') return { path: '/' }
  const from = first(route.query.from)
  const origin = SECTIONS.includes(from) ? from : 'live'
  const show = first(route.query.show)
  return {
    path: `/matches/${matchId}/${origin}`,
    // The rally that was open goes on where it was picked.
    ...(origin === 'live'
      ? { query: { ...(show ? { show } : {}), ...(rallyId ? { rally: rallyId } : {}) } }
      : {}),
  }
}
