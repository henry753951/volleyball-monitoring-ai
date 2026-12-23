import type { ReplayContactEvent, ReplayPath } from '~/lib/coachDomain'

export interface AnalysisContactSemantic {
  courtSide: 'left' | 'right'
  teamLabel: string
  phase: 'serve' | 'pass' | 'set' | 'spike' | 'block'
  typeLabel: '發球' | '接球' | '舉球' | '攻擊' | '殺球' | '攔網'
}

const ACTION_TYPES: Readonly<Record<string, Pick<AnalysisContactSemantic, 'phase' | 'typeLabel'>>> =
  {
    serving: { phase: 'serve', typeLabel: '發球' },
    digging: { phase: 'pass', typeLabel: '接球' },
    setting: { phase: 'set', typeLabel: '舉球' },
    spiking: { phase: 'spike', typeLabel: '殺球' },
    blocking: { phase: 'block', typeLabel: '攔網' },
  }
const COURT_MIDLINE = 0.5

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function analysisContactSemantic(
  event: ReplayContactEvent | undefined,
  teamLabels: Readonly<{ left: string; right: string }>,
): AnalysisContactSemantic | null {
  if (!event) return null
  const evidence = record(event.detection_evidence)
  const legacyLabel =
    typeof evidence?.group_activity_label === 'string' ? evidence.group_activity_label : null
  const match = legacyLabel?.match(/^([lr])_(pass|set|spike)$/)
  if (!match) return hitterSemantic(event, teamLabels)
  const courtSide = match[1] === 'l' ? 'left' : 'right'
  const phase = match[2] as AnalysisContactSemantic['phase']
  return {
    courtSide,
    teamLabel: teamLabels[courtSide],
    phase,
    typeLabel: phase === 'pass' ? '接球' : phase === 'set' ? '舉球' : '攻擊',
  }
}

/** The hitter's own action, which the engine reports since it stopped labelling whole teams. */
function hitterSemantic(
  event: ReplayContactEvent,
  teamLabels: Readonly<{ left: string; right: string }>,
): AnalysisContactSemantic | null {
  const actor = event.actors[0]
  const label = record(actor?.action)?.label
  const type = typeof label === 'string' ? ACTION_TYPES[label.toLowerCase()] : undefined
  if (!type || !actor?.court_pos) return null
  const courtSide = actor.court_pos.x < COURT_MIDLINE ? 'left' : 'right'
  return { courtSide, teamLabel: teamLabels[courtSide], ...type }
}

/** Height of the ball at the contact and its speed afterwards, measured in 3D. */
export function analysisBallMeasureLabel(event: ReplayContactEvent | undefined): string | null {
  const ball = record(record(event?.detection_evidence)?.ball_3d)
  if (typeof ball?.height_m !== 'number') return null
  const height = `球高 ${ball.height_m.toFixed(1)} m`
  return typeof ball.speed_after_mps === 'number'
    ? `${height} · 球速 ${Math.round(ball.speed_after_mps * 3.6)} km/h`
    : height
}

export function analysisPathLabel(
  path: ReplayPath | undefined,
  events: ReadonlyMap<string, ReplayContactEvent>,
  teamLabels: Readonly<{ left: string; right: string }>,
): string | null {
  if (!path || path.render_state !== 'complete') return null
  const start = analysisContactSemantic(events.get(path.start_key_point_id), teamLabels)
  const end = analysisContactSemantic(events.get(path.end_key_point_id), teamLabels)
  if (!start || !end) return null
  const route =
    start.courtSide === end.courtSide
      ? `${start.teamLabel} 隊內球路`
      : `${start.teamLabel} → ${end.teamLabel} 過網球路`
  return `${route}：${start.typeLabel} → ${end.typeLabel}`
}
