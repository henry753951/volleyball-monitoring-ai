import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { actionColor } from '../coach/coachPlayerActions'
import { flightColor, HIT_COLORS, hitColor, hitGroup, hitVar } from './hitColors'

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

  it('gives the way of the ball the colour of the hit that sent it', () => {
    for (const [group, color] of Object.entries(HIT_COLORS))
      expect(flightColor(hitGroup(group))).toBe(color)
    expect(Object.values(HIT_COLORS)).not.toContain(flightColor(undefined))
  })

  it('keeps unknown names neutral', () => {
    expect(hitGroup('constructor')).toBe('other')
    expect(hitColor(null)).toBe(HIT_COLORS.other)
  })
})
