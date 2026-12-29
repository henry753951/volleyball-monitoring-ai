import { describe, expect, it } from 'vitest'
import type { CoachMatchAnalytics, CoachRally } from '~/lib/coach/coachDomain'
import {
  coachRallyContactCount,
  coachRallyNeighbours,
  coachRallyScore,
  playerParticipation,
  teamContactCount,
  teamParticipation,
  teamTracks,
} from './coachPresentation'

const rally = {
  submission: {
    contact_count: 0,
    analysis: { contact_count: 8, ball_path_count: 7, track_count: 12 },
  },
} as CoachRally

const analytics = {
  players: [
    { roster_entry_id: 'player-a', team_id: 'team-a', contact_count: 6 },
    { roster_entry_id: 'player-b', team_id: 'team-b', contact_count: 2 },
  ],
  tracks: [
    {
      roster_entry_id: 'player-a',
      gid_team_id: null,
      rally_id: 'rally-1',
      set_number: 1,
      rally_ordinal: 2,
    },
    {
      roster_entry_id: 'player-a',
      gid_team_id: null,
      rally_id: 'rally-1',
      set_number: 1,
      rally_ordinal: 2,
    },
    {
      roster_entry_id: 'player-a',
      gid_team_id: null,
      rally_id: 'rally-2',
      set_number: 2,
      rally_ordinal: 1,
    },
    {
      roster_entry_id: 'player-b',
      gid_team_id: null,
      rally_id: 'rally-3',
      set_number: 1,
      rally_ordinal: 3,
    },
    {
      roster_entry_id: null,
      gid_team_id: 'team-a',
      team_id: null,
      rally_id: 'rally-4',
      set_number: 2,
      rally_ordinal: 3,
    },
    {
      roster_entry_id: null,
      gid_team_id: null,
      team_id: 'team-a',
      rally_id: 'rally-4',
      set_number: 2,
      rally_ordinal: 3,
    },
  ],
} as CoachMatchAnalytics

describe('coach presentation values', () => {
  it('uses the completed analysis count instead of stale manual contacts', () => {
    expect(coachRallyContactCount(rally)).toBe(8)
  })

  it('resolves previous and next rallies chronologically even when the API returns newest first', () => {
    const rallies = [
      { id: 'set-2-rally-1', set_number: 2, ordinal: 1 },
      { id: 'set-1-rally-2', set_number: 1, ordinal: 2 },
      { id: 'set-1-rally-1', set_number: 1, ordinal: 1 },
    ] as CoachRally[]

    expect(coachRallyNeighbours(rallies, 'set-1-rally-1')).toEqual({
      previous: null,
      next: 'set-1-rally-2',
    })
    expect(coachRallyNeighbours(rallies, 'set-1-rally-2')).toEqual({
      previous: 'set-1-rally-1',
      next: 'set-2-rally-1',
    })
    expect(coachRallyNeighbours(rallies, 'set-2-rally-1')).toEqual({
      previous: 'set-1-rally-2',
      next: null,
    })
  })

  it('deduplicates player participation by rally and orders the newest first', () => {
    expect(playerParticipation(analytics, 'player-a').map(item => item.rally_id)).toEqual([
      'rally-2',
      'rally-1',
    ])
  })

  it('includes roster and anonymous global identities in a team view', () => {
    expect(teamTracks(analytics, 'team-a')).toHaveLength(5)
    expect(teamParticipation(analytics, 'team-a')).toBe(3)
    expect(teamContactCount(analytics, 'team-a')).toBe(6)
  })

  it('counts anonymous AI actions by their projected team', () => {
    const projected = {
      ...analytics,
      action_events: [
        { rally_id: 'rally-1', team_id: 'team-a', roster_entry_id: null },
        { rally_id: 'rally-1', team_id: 'team-a', roster_entry_id: null },
        { rally_id: 'rally-2', team_id: 'team-b', roster_entry_id: null },
      ],
    } as CoachMatchAnalytics

    expect(teamParticipation(projected, 'team-a')).toBe(1)
    expect(teamContactCount(projected, 'team-a')).toBe(2)
  })

  it('keeps roster-based team counts compatible when team projection is absent', () => {
    const legacy = {
      ...analytics,
      action_events: [
        { rally_id: 'rally-1', roster_entry_id: 'player-a' },
        { rally_id: 'rally-2', roster_entry_id: 'player-b' },
      ],
    } as CoachMatchAnalytics

    expect(teamParticipation(legacy, 'team-a')).toBe(1)
    expect(teamContactCount(legacy, 'team-a')).toBe(1)
  })
})

describe('coachRallyScore', () => {
  const rally = (rightTeam: string) =>
    ({
      id: 'r',
      left_score_after: 10,
      right_score_after: 6,
      submission: { right_team_id: rightTeam },
    }) as CoachRally
  const teams = [{ id: 'home' }, { id: 'away' }]
  it('keeps the first team first after the sides changed', () => {
    expect(coachRallyScore({ teams, rallies: [rally('away')] }, 'r')).toEqual({ home: 10, away: 6 })
    expect(coachRallyScore({ teams, rallies: [rally('home')] }, 'r')).toEqual({ home: 6, away: 10 })
    expect(coachRallyScore({ teams, rallies: [] }, 'r')).toBeNull()
  })
})
