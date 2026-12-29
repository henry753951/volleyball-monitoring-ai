import type { CoachRallyReplay, ReplayContactEvent } from '~/lib/coach/coachDomain'
import {
  replayBallEventKindKey,
  replayBallEventKindLabel,
} from '../replay/replayBallEventPresentation'

export const HIT_KINDS = [
  { key: 'serve', label: '發球', short: '發' },
  { key: 'receive', label: '接球', short: '接' },
  { key: 'set', label: '舉球', short: '舉' },
  { key: 'spike', label: '殺球', short: '殺' },
  { key: 'block', label: '攔網', short: '攔' },
] as const
export type HitKind = (typeof HIT_KINDS)[number]['key']

export interface HitPlayer {
  id: string
  jersey: string
  name: string
}
/** One hit of a rally as it counts now, with everything a person has changed. */
export interface MarkedHit {
  id: string
  frame: number
  /** Microseconds from the start of the clip. */
  atUs: string
  trackId: number | null
  side: 'left' | 'right' | null
  teamId: string | null
  kind: HitKind | null
  label: string
  short: string
  player: HitPlayer | null
  /** A person said what kind it is. */
  kindByHand: boolean
  /** The AI was not sure, and nobody has changed or confirmed it since. */
  doubtful: boolean
  /** The time of a hit that was marked by hand before the analysis is part of that marking. */
  movable: boolean
}
type Side = 'left' | 'right' | null
const sideOf = (value: string | null | undefined): Side => {
  const side = value?.toLowerCase()
  return side === 'left' || side === 'right' ? side : null
}

function kindOf(events: readonly ReplayContactEvent[], event: ReplayContactEvent): HitKind | null {
  const key = replayBallEventKindKey(events, event)
  if (key === 'contact') return null
  return key === 'serve_receive' || key === 'spike_receive' ? 'receive' : key
}

export function markedHits(replay: CoachRallyReplay | null): MarkedHit[] {
  const analysis = replay?.analysis
  if (!analysis) return []
  const events = analysis.contact_events
  return events
    .map(event => {
      const trackId = event.actors[0]?.track_id ?? null
      const track = analysis.tracks.find(item => item.track_id === trackId)
      const side = sideOf(track?.court_side)
      const who = track?.identity ?? event.ball_event?.actor ?? null
      const kind = kindOf(events, event)
      return {
        id: event.key_point_id,
        frame: Number(event.resolved_frame_index ?? event.anchor_frame_index),
        atUs: event.anchor_time_us,
        trackId,
        side,
        teamId:
          side === 'left'
            ? replay.rally.left_team.id
            : side === 'right'
              ? replay.rally.right_team.id
              : null,
        kind,
        label: kind ? replayBallEventKindLabel(events, event) : '擊球',
        short: HIT_KINDS.find(item => item.key === kind)?.short ?? '？',
        player: who && { id: who.roster_entry_id, jersey: who.jersey_number, name: who.name },
        kindByHand: event.ball_event?.semantic_source === 'human_review',
        doubtful:
          event.quality_flags.includes('touch_in_doubt') &&
          !event.quality_flags.includes('manual_review_effective') &&
          event.ball_event?.semantic_source !== 'human_review',
        movable: event.anchor_origin === 'ai_detected' || event.anchor_origin === 'review_manual',
      }
    })
    .toSorted((left, right) => left.frame - right.frame)
}

/** Somebody whom the analysis followed through the picture. */
export interface SeenPerson {
  trackId: number
  side: Side
  teamId: string | null
  player: HitPlayer | null
  first: number
  last: number
}
export function seenPeople(replay: CoachRallyReplay | null): SeenPerson[] {
  return (replay?.analysis?.tracks ?? []).map(track => {
    const side = sideOf(track.court_side)
    return {
      trackId: track.track_id,
      side,
      teamId:
        side === 'left'
          ? replay!.rally.left_team.id
          : side === 'right'
            ? replay!.rally.right_team.id
            : null,
      player: track.identity && {
        id: track.identity.roster_entry_id,
        jersey: track.identity.jersey_number,
        name: track.identity.name,
      },
      first: Number(track.first_frame_index),
      last: Number(track.last_frame_index),
    }
  })
}
export const isSeenAt = (person: SeenPerson, frame: number) =>
  person.first <= frame && person.last >= frame

/**
 * What it means when a number is chosen for a hit. Somebody with that number is in the picture:
 * it was them. Nobody is, or the hitter was pointed at in the picture: that is who the hitter is.
 */
export function meaningOfPlayer(
  people: readonly SeenPerson[],
  hit: { frame: number; trackId: number | null },
  playerId: string,
  pointedAt: number | null,
): { hitter: number } | { name: number } | null {
  if (pointedAt !== null) return { name: pointedAt }
  const them = people.find(person => person.player?.id === playerId && isSeenAt(person, hit.frame))
  if (them) return { hitter: them.trackId }
  return hit.trackId === null ? null : { name: hit.trackId }
}
