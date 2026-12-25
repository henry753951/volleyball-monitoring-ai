import type { CoachRallyReplay } from '~/lib/coachDomain'
import { replayBallEventKindLabel } from './replayBallEventPresentation'
import { eventSpeedKmh } from './stagePresentation'

export interface RallyHit {
  id: string
  /** Seconds from the start of the clip. */
  at: number
  label: string
  jersey: string | null
  name: string | null
  playerId: string | null
  teamId: string | null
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
  const events = analysis.contact_events
  return events
    .map(event => {
      const evidence = event.detection_evidence as { ball_3d?: { speed_after_mps?: number } } | null
      const track = analysis.tracks.find(item => item.track_id === event.actors[0]?.track_id)
      const identity = event.ball_event?.actor ?? track?.identity ?? null
      const kind = replayBallEventKindLabel(events, event)
      const label = kind === 'HIT' ? '擊球' : kind
      const speed = evidence?.ball_3d?.speed_after_mps ?? null
      return {
        id: event.key_point_id,
        at: Number(event.anchor_time_us) / 1_000_000,
        label,
        ball: event.ball?.frame_pos ?? null,
        jersey: identity?.jersey_number ?? null,
        name: identity?.name ?? null,
        playerId: identity?.roster_entry_id ?? null,
        // Without a name the side of the court still tells the team.
        teamId:
          (identity && teamOfPlayer.get(identity.roster_entry_id)) ??
          (track?.court_side?.toLowerCase() === 'left'
            ? replay.rally.left_team.id
            : track?.court_side?.toLowerCase() === 'right'
              ? replay.rally.right_team.id
              : null),
        // Spikes are measured far too slow, so only serves show a speed.
        kmh:
          label === '發球'
            ? eventSpeedKmh({ ball_3d: { height_m: null, speed_mps: speed } })
            : null,
      }
    })
    .toSorted((left, right) => left.at - right.at)
}
