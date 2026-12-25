export function isProtectedPath(path: string): boolean {
  // The coach surface is the product entry point, not a public landing page.
  // Keep only the login route public so a stale session cannot leave users on
  // a partially rendered, unauthenticated coach screen.
  return path !== '/login'
}

export type ViewerBoundaryState = 'loading' | 'authenticated' | 'unauthenticated' | 'error'

export function classifyViewerState(
  checked: boolean,
  pending: boolean,
  viewer: unknown,
  error: unknown,
): ViewerBoundaryState {
  if (pending || !checked) return 'loading'
  if (error) return 'error'
  return viewer ? 'authenticated' : 'unauthenticated'
}

/** Only the server can say that nobody is logged in; a request that got no answer says nothing. */
export function isUnauthenticated(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'UNAUTHENTICATED'
}

/** A page opens without a confirmed login when the line is down, and shows what it already has. */
export function needsLogin(viewer: unknown, checked: boolean, error: unknown): boolean {
  if (viewer || !checked) return false
  return !error || isUnauthenticated(error)
}
