import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { CoachRallyReplay } from '~/lib/coach/coachDomain'
import type { CoachPlayerActionEvent } from '~/utils/coach/coachPlayerActions'
import { useHitActorCorrection } from './useHitActorCorrection'

const contact = (id: string, us: string, player: string) => ({
  key_point_id: id,
  anchor_time_us: us,
  anchor_frame_index: '0',
  resolved_frame_index: null,
  ball_event: { actor: { roster_entry_id: player } },
})

describe('whose hit is corrected', () => {
  it('is told by the id of the hit, not by the time that lies closest', () => {
    vi.stubGlobal('useAnalysisReview', () => ({}))
    const replay = {
      analysis: {
        tracks: [],
        contact_events: [contact('first', '1000000', 'a'), contact('moved', '5000000', 'b')],
      },
    } as unknown as CoachRallyReplay
    const event = ref({ id: 'e', anchorTimeUs: '1200000', contactId: 'moved' })
    const { actorId } = useHitActorCorrection({
      event: event as never as typeof event & { value: CoachPlayerActionEvent },
      replay: ref(replay),
      saved: async () => undefined,
    })
    expect(actorId.value).toBe('b')
    vi.unstubAllGlobals()
  })
})
