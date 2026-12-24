import type { LocationQuery, RouteLocationNormalizedLoaded } from 'vue-router'

const SECTIONS = ['live', 'rallies', 'players', 'stats']

function first(value: LocationQuery[string] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

/** Where the arrow in the bar goes: the list of matches, or the page a replay was opened from. */
export function barParent(route: Pick<RouteLocationNormalizedLoaded, 'path' | 'query'>): {
  path: string
  query?: Record<string, string>
} {
  const [, , matchId, section] = route.path.split('/')
  if (section !== 'replay') return { path: '/' }
  const from = first(route.query.from)
  const origin = SECTIONS.includes(from) ? from : 'rallies'
  const show = first(route.query.show)
  return {
    path: `/matches/${matchId}/${origin}`,
    ...(origin === 'rallies' && show ? { query: { show } } : {}),
  }
}
