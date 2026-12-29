import { describe, expect, it } from 'vitest'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { markedHits, meaningOfPlayer, seenPeople, type SeenPerson } from './markedHits'

const event = (id: string, frame: number, trackId: number | null, more = {}) => ({
  key_point_id: id,
  anchor_origin: 'ai_detected',
  sequence_index: frame,
  anchor_frame_index: String(frame),
  resolved_frame_index: null,
  anchor_time_us: String(frame * 1000),
  actors: trackId === null ? [] : [{ track_id: trackId, action: { label: 'Spiking' } }],
  ball_event: { kind: 'contact', semantic_source: 'system_default', actor: null },
  quality_flags: [] as string[],
  ...more,
})
const replay = {
  rally: { id: 'r', left_team: { id: 'L' }, right_team: { id: 'R' } },
  analysis: {
    tracks: [
      {
        track_id: 1,
        court_side: 'left',
        first_frame_index: '0',
        last_frame_index: '100',
        identity: { roster_entry_id: 'p7', jersey_number: '7', name: '七號' },
      },
      {
        track_id: 2,
        court_side: 'right',
        first_frame_index: '0',
        last_frame_index: '40',
        identity: null,
      },
    ],
    contact_events: [
      event('b', 50, 1),
      event('a', 10, 2, {
        ball_event: { kind: 'set', semantic_source: 'human_review', actor: null },
      }),
    ],
  },
} as unknown as CoachRallyReplay

describe('hits of a rally', () => {
  it('puts them in order, with the kind a person said before what the hitter did', () => {
    expect(markedHits(replay)).toMatchObject([
      { id: 'a', kind: 'set', short: '舉', teamId: 'R', player: null, kindByHand: true },
      {
        id: 'b',
        kind: 'spike',
        short: '殺',
        teamId: 'L',
        player: { jersey: '7' },
        kindByHand: false,
      },
    ])
  })
})

describe('choosing a number for a hit', () => {
  const people: SeenPerson[] = seenPeople(replay)
  it('makes the one with that number the hitter when they are in the picture', () => {
    expect(meaningOfPlayer(people, { frame: 30, trackId: 2 }, 'p7', null)).toEqual({ hitter: 1 })
  })
  it('names the hitter when nobody in the picture has that number', () => {
    expect(meaningOfPlayer(people, { frame: 30, trackId: 2 }, 'p9', null)).toEqual({ name: 2 })
  })
  it('names whoever was pointed at, also when the AI gave the number to somebody else', () => {
    expect(meaningOfPlayer(people, { frame: 30, trackId: 2 }, 'p7', 2)).toEqual({ name: 2 })
  })
  it('does not know whom to name without a hitter', () => {
    expect(meaningOfPlayer(people, { frame: 30, trackId: null }, 'p9', null)).toBeNull()
  })
})

describe('doubts', () => {
  it('asks about a hit the AI was not sure of until somebody has looked at it', () => {
    const only = (more: object) =>
      markedHits({
        ...replay,
        analysis: { ...replay.analysis!, contact_events: [event('x', 30, 1, more)] },
      } as never)[0]!.doubtful
    expect(only({})).toBe(false)
    expect(only({ quality_flags: ['touch_in_doubt'] })).toBe(true)
    expect(only({ quality_flags: ['touch_in_doubt', 'manual_review_effective'] })).toBe(false)
    expect(
      only({
        quality_flags: ['touch_in_doubt'],
        ball_event: { kind: 'set', semantic_source: 'human_review', actor: null },
      }),
    ).toBe(false)
  })
})
