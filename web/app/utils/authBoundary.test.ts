import { describe, expect, it } from 'vitest'
import { classifyViewerState, isProtectedPath, needsLogin } from './authBoundary'

describe('auth boundary paths', () => {
  it('protects the coach entry point and all application routes', () => {
    expect(isProtectedPath('/')).toBe(true)
    expect(isProtectedPath('/control')).toBe(true)
    expect(isProtectedPath('/matches/new')).toBe(true)
    expect(isProtectedPath('/matches/real-id/live')).toBe(true)
    expect(isProtectedPath('/annotate/real-id')).toBe(true)
    expect(isProtectedPath('/settings')).toBe(true)
    expect(isProtectedPath('/login')).toBe(false)
  })

  it('distinguishes unauthenticated from an unavailable auth service', () => {
    expect(classifyViewerState(true, false, null, null)).toBe('unauthenticated')
    expect(classifyViewerState(true, false, null, new Error('offline'))).toBe('error')
    expect(classifyViewerState(false, true, null, null)).toBe('loading')
  })

  it('sends to the login page only when the server says so', () => {
    expect(needsLogin(null, true, null)).toBe(true)
    expect(needsLogin(null, true, { code: 'UNAUTHENTICATED' })).toBe(true)
    expect(needsLogin(null, true, { code: 'NETWORK' })).toBe(false)
    expect(needsLogin(null, true, new Error('offline'))).toBe(false)
    expect(needsLogin(null, false, null)).toBe(false)
    expect(needsLogin({ id: 'u' }, true, null)).toBe(false)
  })
})
