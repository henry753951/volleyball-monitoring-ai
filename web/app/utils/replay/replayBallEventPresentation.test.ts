import { describe, expect, it } from 'vitest'
import type { ReplayContactEvent } from '~/lib/coach/coachDomain'
import { replayBallEventKindKey, replayBallEventKindLabel } from './replayBallEventPresentation'

function event(
  sequence_index: number,
  kind: NonNullable<ReplayContactEvent['ball_event']>['kind'],
  result: NonNullable<ReplayContactEvent['ball_event']>['result'] = null,
) {
  return {
    key_point_id: String(sequence_index),
    sequence_index,
    ball_event: { ordinal: sequence_index + 1, kind, result },
  } as ReplayContactEvent
}

describe('replay ball-event presentation', () => {
  it('derives receive categories from the immediately preceding ball event', () => {
    const events = [
      event(0, 'serve', 'success'),
      event(1, 'receive', 'success'),
      event(2, 'spike', 'failure'),
      event(3, 'receive', 'failure'),
      event(4, 'contact'),
      event(5, 'receive', 'success'),
    ]

    expect(replayBallEventKindKey(events, events[1]!)).toBe('serve_receive')
    expect(replayBallEventKindKey(events, events[3]!)).toBe('spike_receive')
    expect(replayBallEventKindKey(events, events[5]!)).toBe('receive')
    expect(replayBallEventKindLabel(events, events[3]!)).toBe('接殺')
    expect(replayBallEventKindLabel(events, events[4]!)).toBe('HIT')
  })

  it('reads the type of an unlabelled hit from its hitter and keeps human labels', () => {
    const hit = (item: ReplayContactEvent, label: string) =>
      ({ ...item, actors: [{ track_id: 1, action: { label } }] }) as ReplayContactEvent
    const events = [
      hit(event(0, 'serve'), 'serving'),
      hit(event(1, 'receive'), 'setting'),
      hit(event(2, 'contact'), 'setting'),
      hit(event(3, 'contact'), 'spiking'),
      hit(event(4, 'contact'), 'digging'),
      hit(event(5, 'contact'), 'standing'),
    ]

    expect(events.map(item => replayBallEventKindLabel(events, item))).toEqual([
      '發球',
      '接發',
      '舉球',
      '殺球',
      '接殺',
      'HIT',
    ])
  })
})
