import { replayContacts } from '../replay/replayFlight'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import { replayBallEventKindLabel } from '../replay/replayBallEventPresentation'
import { hitReadings, type SpeedReading } from '../replay/hitSpeed'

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
  samples: SpeedReading['samples']
  inFlight?: boolean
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
  const speeds = hitReadings(replay, events)
  return events
    .map(event => {
      const trackId = event.ball_event?.actor?.track_id ?? event.actors[0]?.track_id ?? null
      const track = analysis.tracks.find(item => item.track_id === trackId)
      const speed = speeds.get(event.key_point_id)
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
        trackId,
        // Without a name the side of the court still tells the team.
        teamId:
          (identity && teamOfPlayer.get(identity.roster_entry_id)) ??
          (track?.court_side?.toLowerCase() === 'left'
            ? replay.rally.left_team.id
            : track?.court_side?.toLowerCase() === 'right'
              ? replay.rally.right_team.id
              : null),
        kmh: speed?.kmh ?? null,
        samples: speed?.samples ?? [],
        inFlight: speed?.inFlight,
      }
    })
    .toSorted((left, right) => left.at - right.at)
}
