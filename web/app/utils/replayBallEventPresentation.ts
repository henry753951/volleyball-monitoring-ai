import type { ReplayContactEvent } from '~/lib/coachDomain'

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
  const kind =
    event.ball_event?.kind ??
    (event.sequence_index === 0 ? 'serve' : event.sequence_index === 1 ? 'receive' : 'contact')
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
  const previousKind = semanticKind(previousReplayBallEvent(events, event) ?? event)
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

export function replayBallEventLabel(
  events: readonly ReplayContactEvent[],
  event: ReplayContactEvent,
) {
  const label = replayBallEventKindLabel(events, event)
  const result = event.ball_event?.result
  const resultLabel = result === 'success' ? '成功' : result === 'failure' ? '失敗' : null
  return resultLabel ? `${label} · ${resultLabel}` : label
}
