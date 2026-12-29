import { expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { replayContacts } from './replayFlight'
import { replayTouches } from './replayTouches'
import { rallyHits } from '../stage/stageRally'
const event = (i: number, kind: string) => ({
  sequence_index: i,
  key_point_id: String(i),
  anchor_time_us: String(i * 1e6),
  ball_event: { kind, semantic_source: 'system_default' },
  actors: [{ action: { label: 'spiking' } }],
  ball: {},
})
function example(next: string) {
  return {
    analysis: {
      tracks: [],
      paths: [],
      contact_events: [event(0, 'receive'), event(1, 'contact'), event(2, next)],
      ball_track: Array.from({ length: 31 }, (_, i) => [
        1 + i / 30,
        14,
        3,
        2 + 3 * Math.sin((i / 30) * Math.PI),
      ]),
    },
  } as unknown as CoachRallyReplay
}
it('checks the outgoing pass before calling an overhead save or a jump set a spike', () => {
  for (const [next, label] of [
    ['spike', '舉球'],
    ['set', '接球'],
  ] as const) {
    const replay = example(next)
    if (next === 'spike') {
      const nextContact = replay.analysis!.contact_events[2]!
      nextContact.actors = []
      nextContact.ball_event!.actor = {
        track_id: null,
        jersey_number: '6',
        roster_entry_id: '6',
        name: 'Wing',
      }
    }
    expect(rallyHits(replay, new Map())[1]).toMatchObject({ label, kmh: null })
    expect(replayTouches(replay)[1]).toMatchObject({ label, kmh: null })
    expect(replay.analysis!.contact_events[1]!.ball_event!.kind).toBe('contact')
  }
})
it('does not relabel a manual event, block, net crossing, incomplete flight or back-row attack', () => {
  for (const test of ['manual', 'block', 'cross', 'gap', 'low']) {
    const a = example(test === 'block' ? 'block' : 'set').analysis!
    if (test === 'manual') a.contact_events[1]!.ball_event!.semantic_source = 'human'
    if (test === 'cross') a.ball_track![15]![1] = 8
    if (test === 'gap') a.ball_track!.splice(4, 10)
    if (test === 'low') a.ball_track!.forEach(q => (q[3] = 2))
    expect(replayContacts(a)[1]).toBe(a.contact_events[1])
  }
})
