import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { actionDisplayLabel, actionColor, actionKey, coachBallType } from './coachPlayerActions'

describe('coachPlayerActions', () => {
  it('translates known labels without hiding provider-specific labels', () => {
    expect(actionDisplayLabel({ label: 'spiking', confidence: 0.92 })).toBe('殺球')
    expect(actionDisplayLabel({ label: 'standing' })).toBe('站立')
    expect(actionDisplayLabel({ label: 'jump-float custom' })).toBe('jump-float custom')
    expect(actionKey('Jump Float')).toBe('jump_float')
    expect(actionColor('spiking')).not.toBe(actionColor('digging'))
  })

  it('groups coach ball types into the four human-facing categories', () => {
    const events = [
      { key_point_id: 'serve', ball_event: { ordinal: 1, kind: 'serve' } },
      { key_point_id: 'receive', ball_event: { ordinal: 2, kind: 'receive' } },
      { key_point_id: 'spike', ball_event: { ordinal: 3, kind: 'spike' } },
      { key_point_id: 'contact', ball_event: { ordinal: 4, kind: 'contact' } },
    ] as unknown as NonNullable<CoachRallyReplay['analysis']>['contact_events']

    expect(coachBallType(events, events[0]!)).toEqual({ key: 'serve', label: '發球' })
    expect(coachBallType(events, events[1]!)).toEqual({
      key: 'serve_receive',
      label: '接發',
    })
    expect(coachBallType(events, events[2]!)).toEqual({ key: 'spike', label: '殺球' })
    expect(coachBallType(events, events[3]!)).toEqual({ key: 'hit', label: '擊球' })
  })
})
