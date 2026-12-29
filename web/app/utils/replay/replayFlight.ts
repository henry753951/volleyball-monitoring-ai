import type { CoachRallyReplay, ReplayContactEvent } from '~/lib/coach/coachDomain'
import { replayBallEventKindKey } from './replayBallEventPresentation'

type Analysis = NonNullable<CoachRallyReplay['analysis']>
const NET = 9
const GAP = 0.12
const time = (event: ReplayContactEvent) => Number(event.anchor_time_us) / 1e6

/** An unbroken, rising pass to the next contact. Stay clear of the tape: a
 * blocked spike can come back on the same side and still be a spike. */
function passSide(track: NonNullable<Analysis['ball_track']>, from: number, to: number) {
  if (to - from < 0.45 || to - from > 3) return 0
  let last = from,
    side = 0,
    start = 0,
    peak = 0,
    count = 0
  for (const [at, x, , z] of track) {
    if (at < from) continue
    if (at > to) break
    if (!Number.isFinite(x + z) || at - last > GAP || Math.abs(x - NET) < 0.65 || z < 0.35) return 0
    if (!side) {
      side = Math.sign(x - NET)
      start = z
    }
    if (side !== Math.sign(x - NET)) return 0
    last = at
    peak = Math.max(peak, z)
    count++
  }
  return count >= 6 && to - last <= GAP && peak - start > 0.9 ? side : 0
}

/** The pose head can see an overhead arm swing on a rescue or jump set.
 * Resolve only unlabelled contacts for playback. Keep the submitted events intact. */
export function replayContacts(analysis: Analysis) {
  const { contact_events: events, ball_track: track } = analysis
  if (!track?.length) return events
  return events.map((event, i) => {
    const label = event.ball_event
    const next = events[i + 1]
    if (
      !next ||
      label?.kind !== 'contact' ||
      !['system_default', 'automatic'].includes(label.semantic_source) ||
      label.result ||
      event.is_terminal
    )
      return event
    const kind = replayBallEventKindKey(events, event)
    if (kind !== 'spike' && kind !== 'set') return event
    const after = replayBallEventKindKey(events, next)
    if (
      after === 'block' ||
      after === 'serve' ||
      next.is_terminal ||
      (!next.actors?.length && !next.ball_event?.actor)
    )
      return event
    const side = passSide(track, time(event), time(next))
    if (!side) return event
    const before = events[i - 1]
    const incoming = before && replayBallEventKindKey(events, before)
    const from =
      before &&
      (before.detection_evidence as { ball_3d?: { court_pos?: { x: number } } } | null)?.ball_3d
        ?.court_pos?.x
    const defended =
      (incoming === 'spike' || incoming === 'serve') && from != null && (from - 0.5) * side < 0
    const replacement: 'receive' | 'set' | null = defended
      ? 'receive'
      : kind === 'spike'
        ? after === 'spike'
          ? 'set'
          : 'receive'
        : null
    return replacement ? { ...event, ball_event: { ...label, kind: replacement } } : event
  })
}
