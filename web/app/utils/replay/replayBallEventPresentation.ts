import type { ReplayContactEvent } from '~/lib/coach/coachDomain'

export type ReplayBallEventKindKey =
  | 'serve'
  | 'serve_receive'
  | 'spike_receive'
  | 'receive'
  | 'contact'
  | 'spike'
  | 'set'
  | 'block'

const HITTER_KINDS: Readonly<Record<string, ReplayBallEventKindKey>> = {
  serving: 'serve',
  digging: 'receive',
  setting: 'set',
  spiking: 'spike',
  blocking: 'block',
}

function hitterKind(event: ReplayContactEvent): ReplayBallEventKindKey | null {
  const action = event.actors?.[0]?.action
  const label =
    action && typeof action === 'object' ? (action as Record<string, unknown>).label : action
  return typeof label === 'string' ? (HITTER_KINDS[label.toLowerCase()] ?? null) : null
}

function semanticKind(event: ReplayContactEvent) {
  // A serve can be missed, so the place in the order only counts when nothing else is known.
  const kind =
    event.ball_event?.kind ??
    hitterKind(event) ??
    (event.sequence_index === 0 ? 'serve' : 'contact')
  // Nobody labelled this hit: what its hitter was doing tells the type.
  return kind === 'contact' ? (hitterKind(event) ?? kind) : kind
}

export function previousReplayBallEvent(
  events: readonly ReplayContactEvent[],
  event: ReplayContactEvent,
) {
  return events.reduce<ReplayContactEvent | null>((previous, candidate) => {
    if (candidate.sequence_index >= event.sequence_index) return previous
    if (!previous || candidate.sequence_index > previous.sequence_index) return candidate
    return previous
  }, null)
}

export function replayBallEventKindKey(
  events: readonly ReplayContactEvent[],
  event: ReplayContactEvent,
): ReplayBallEventKindKey {
  const kind = semanticKind(event)
  if (kind !== 'receive') return kind
  const previous = previousReplayBallEvent(events, event)
  // The first touch of a rally whose serve was not seen.
  if (!previous) return 'serve_receive'
  const previousKind = semanticKind(previous)
  if (previousKind === 'serve') return 'serve_receive'
  if (previousKind === 'spike') return 'spike_receive'
  return 'receive'
}

export function replayBallEventKindLabel(
  events: readonly ReplayContactEvent[],
  event: ReplayContactEvent,
) {
  const kind = replayBallEventKindKey(events, event)
  if (kind === 'serve') return '發球'
  if (kind === 'serve_receive') return '接發'
  if (kind === 'spike_receive') return '接殺'
  if (kind === 'spike') return '殺球'
  if (kind === 'receive') return '接球'
  if (kind === 'set') return '舉球'
  if (kind === 'block') return '攔網'
  return 'HIT'
}
