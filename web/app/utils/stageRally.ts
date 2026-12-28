import { replayContacts } from './replayFlight'
import type { CoachRallyReplay } from '~/lib/coachDomain'
import { replayBallEventKindLabel } from './replayBallEventPresentation'
import { hitSpeeds } from './hitSpeed'

export interface RallyHit {
  id: string
  /** Seconds from the start of the clip. */
  at: number
  label: string
  jersey: string | null
  name: string | null
  playerId: string | null
  teamId: string | null
  /** Who hit it, as the analysis followed them through the picture. */
  trackId: number | null
  kmh: number | null
  /** Where the ball was in the picture, in shares of it. */
  ball: { x: number; y: number } | null
}

/** Every touch of a rally with what the audience can read about it. */
export function rallyHits(
  replay: CoachRallyReplay | null,
  teamOfPlayer: ReadonlyMap<string, string>,
): RallyHit[] {
  const analysis = replay?.analysis
  if (!analysis) return []
  const events = replayContacts(analysis)
  const speeds = hitSpeeds(replay, events)
  return events
    .map(event => {
      const track = analysis.tracks.find(item => item.track_id === event.actors[0]?.track_id)
      const identity = event.ball_event?.actor ?? track?.identity ?? null
      const kind = replayBallEventKindLabel(events, event)
      const label = kind === 'HIT' ? '擊球' : kind
      return {
        id: event.key_point_id,
        at: Number(event.anchor_time_us) / 1_000_000,
        label,
        ball: event.ball?.frame_pos ?? null,
        jersey: identity?.jersey_number ?? null,
        name: identity?.name ?? null,
        playerId: identity?.roster_entry_id ?? null,
        trackId: event.actors[0]?.track_id ?? event.ball_event?.actor?.track_id ?? null,
        // Without a name the side of the court still tells the team.
        teamId:
          (identity && teamOfPlayer.get(identity.roster_entry_id)) ??
          (track?.court_side?.toLowerCase() === 'left'
            ? replay.rally.left_team.id
            : track?.court_side?.toLowerCase() === 'right'
              ? replay.rally.right_team.id
              : null),
        kmh: speeds.get(event.key_point_id) ?? null,
      }
    })
    .toSorted((left, right) => left.at - right.at)
}
