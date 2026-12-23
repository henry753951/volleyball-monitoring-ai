import { describe, expect, it } from 'vitest'
import type { ReplayContactEvent, ReplayPath } from '~/lib/coachDomain'
import {
  analysisBallMeasureLabel,
  analysisContactSemantic,
  analysisPathLabel,
} from './analysisContactPresentation'

function event(id: string, label: string): ReplayContactEvent {
  return {
    key_point_id: id,
    detection_evidence: { group_activity_label: label },
    sequence_index: 0,
    marker_kind: 'contact',
    is_terminal: false,
    anchor_frame_index: '10',
    resolved_frame_index: '10',
    anchor_time_us: '100000',
    association_state: 'resolved_single',
    ball: { state: 'observed', frame_index: '10', frame_pos: { x: 0.5, y: 0.5 } },
    quality_flags: [],
    actors: [],
    candidates: [],
    representative_court_positions: [],
  }
}

const teams = { left: 'IRI', right: 'ALG' }

describe('analysis contact presentation', () => {
  it('maps legacy left and right phases to team-aware ball types', () => {
    expect(analysisContactSemantic(event('a', 'l_set'), teams)).toEqual({
      courtSide: 'left',
      teamLabel: 'IRI',
      phase: 'set',
      typeLabel: '舉球',
    })
    expect(analysisContactSemantic(event('b', 'r_spike'), teams)?.typeLabel).toBe('攻擊')
  })

  it('reads the hit type from the hitter when no team phase is reported', () => {
    const hit = (label: string, x: number): ReplayContactEvent => ({
      ...event('a', ''),
      detection_evidence: null,
      actors: [
        {
          track_id: 1,
          observation_frame_index: '10',
          association_confidence: 0.9,
          frame_bbox: null,
          frame_foot_pos: null,
          court_pos: { x, y: 0.5 },
          action: { label },
        },
      ],
    })

    expect(analysisContactSemantic(hit('serving', 0.98), teams)).toEqual({
      courtSide: 'right',
      teamLabel: 'ALG',
      phase: 'serve',
      typeLabel: '發球',
    })
    expect(analysisContactSemantic(hit('blocking', 0.4), teams)?.typeLabel).toBe('攔網')
    expect(analysisContactSemantic(hit('standing', 0.4), teams)).toBeNull()
  })

  it('shows the measured ball only when it exists', () => {
    const measured = (ball_3d: unknown): ReplayContactEvent => ({
      ...event('a', ''),
      detection_evidence: { ball_3d },
    })

    expect(analysisBallMeasureLabel(measured({ height_m: 2.74, speed_after_mps: 17.2 }))).toBe(
      '球高 2.7 m · 球速 62 km/h',
    )
    expect(analysisBallMeasureLabel(measured({ height_m: 1, speed_after_mps: null }))).toBe(
      '球高 1.0 m',
    )
    expect(analysisBallMeasureLabel(event('a', 'l_set'))).toBeNull()
    expect(analysisBallMeasureLabel(undefined)).toBeNull()
  })

  it('labels a complete cross-net path from adjacent contacts', () => {
    const start = event('a', 'l_spike')
    const end = event('b', 'r_pass')
    const path = {
      start_key_point_id: 'a',
      end_key_point_id: 'b',
      render_state: 'complete',
    } as ReplayPath

    expect(
      analysisPathLabel(
        path,
        new Map([
          ['a', start],
          ['b', end],
        ]),
        teams,
      ),
    ).toBe('IRI → ALG 過網球路：攻擊 → 接球')
  })
})
