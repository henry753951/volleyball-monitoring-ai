import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { actionColor } from '../coach/coachPlayerActions'
import { flightColor, flightColorAt, HIT_COLORS, hitColor, hitGroup, hitVar } from './hitColors'

describe('hitColors', () => {
  it('is the same as the tokens', () => {
    // vitest runs from web/ and from the repository root.
    const css = ['app', 'web/app']
      .map(root => {
        try {
          return readFileSync(`${root}/assets/css/tokens.css`, 'utf8')
        } catch {
          return ''
        }
      })
      .join('')
    for (const [group, color] of Object.entries(HIT_COLORS))
      expect(css).toContain(`--hit-${group}: ${color};`)
  })

  it('gives every name of one kind of hit the same colour', () => {
    expect(new Set(['spike', 'spiking', 'attack'].map(hitColor))).toEqual(
      new Set([HIT_COLORS.attack]),
    )
    expect(hitGroup('serve_receive')).toBe('receive')
    expect(hitVar('digging')).toBe('var(--hit-receive)')
    expect(actionColor('setting')).toBe(HIT_COLORS.set)
  })

  it('colours the way of the ball by the hit that sent it, where that decides something', () => {
    const plain = flightColor(undefined)
    expect(['serve', 'attack', 'block'].map(key => flightColor(hitGroup(key)))).toEqual([
      HIT_COLORS.serve,
      HIT_COLORS.attack,
      HIT_COLORS.block,
    ])
    expect(flightColor('set')).toBe(plain)
    const hits = [
      { at: 1, hit: 'serve' },
      { at: 2, hit: 'receive' },
      { at: 3, hit: 'attack' },
    ] as const
    expect([0.5, 1, 2.5, 3].map(at => flightColorAt(hits, at))).toEqual([
      plain,
      HIT_COLORS.serve,
      plain,
      HIT_COLORS.attack,
    ])
  })

  it('keeps unknown names neutral', () => {
    expect(hitGroup('constructor')).toBe('other')
    expect(hitColor(null)).toBe(HIT_COLORS.other)
  })
})
