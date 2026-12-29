// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CoachRally } from '~/lib/coach/coachDomain'
import { drawingWidth, smallScreen } from './smallScreen'
import { rallyClipUrl } from '../stage/stagePresentation'

const rally = { id: 'r', submission: { clip: { id: 'c' } } } as unknown as CoachRally
afterEach(() => vi.unstubAllGlobals())

describe('a phone gets half the size', () => {
  it('also when it is held sideways', () => {
    for (const [width, height] of [
      [393, 852],
      [852, 393],
    ]) {
      vi.stubGlobal('screen', { width, height })
      expect(smallScreen()).toBe(true)
      expect(drawingWidth()).toBe(960)
      expect(rallyClipUrl(rally)).toContain('&size=small')
    }
  })
  it('and a computer the whole one', () => {
    vi.stubGlobal('screen', { width: 1440, height: 900 })
    expect(drawingWidth()).toBe(1920)
    expect(rallyClipUrl(rally)).not.toContain('size')
  })
})
