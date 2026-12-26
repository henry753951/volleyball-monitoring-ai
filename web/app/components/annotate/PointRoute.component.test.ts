import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { annotationWorkstationServiceKey } from '~/services/annotation-workstation/annotation-workstation.service'
import PointRoute from './PointRoute.vue'

const teams = [
  { id: 'iri', name: 'Iran', shortName: 'IRI' },
  { id: 'alg', name: 'Algeria', shortName: 'ALG' },
]
/** Iran stands on the left unless `turned`. */
const rally = (
  ordinal: number,
  winner: string | null,
  score: [number, number],
  turned = false,
) => ({
  id: `r${ordinal}`,
  ordinal,
  display_ordinal: ordinal,
  display_set_number: 1,
  processing_status: 'completed',
  scoring_team_id: winner,
  scoring_basis: 'next_serve',
  left_score_after: turned ? score[1] : score[0],
  right_score_after: turned ? score[0] : score[1],
  submission: {
    id: `s${ordinal}`,
    left_team_id: turned ? 'alg' : 'iri',
    right_team_id: turned ? 'iri' : 'alg',
    scoring_court_side: winner ? ((winner === 'iri') !== turned ? 'left' : 'right') : null,
    boundaries: [{ kind: 'start', capture_time_us: String(ordinal * 1000) }],
    key_points: [],
    clip: null,
    analysis: { status: 'completed', contact_count: 3 },
  },
})

function show() {
  const execute = vi.fn()
  const setPoint = vi.fn()
  const selectRally = vi.fn()
  const wrapper = mount(PointRoute, {
    global: {
      provide: {
        [annotationWorkstationServiceKey as symbol]: {
          actions: {
            execute,
            state: () => computed(() => ({ enabled: true, pending: false, reason: null })),
          },
          segments: {
            deletePending: ref(false),
            placementSaving: ref(false),
            pointPending: ref(null),
            setPoint,
            requestDelete: vi.fn(),
          },
          timeline: { selectRally, selectHistorical: vi.fn() },
        },
      },
      stubs: {
        UiAnimatedModal: {
          props: ['open'],
          template: '<div v-if="open"><slot /><slot name="footer" /></div>',
        },
        UiButton: { template: '<button><slot /></button>' },
        UiScrollArea: { template: '<div><slot /></div>' },
        UiPopover: { template: '<div><slot name="trigger" /><slot /></div>' },
        UiIconButton: { template: '<button><slot /></button>' },
        UiRow: { props: ['title'], template: '<button>{{ title }}</button>' },
      },
    },
    props: {
      teams,
      colors: { home: '#ff0000', away: '#00ff00' },
      rallies: [
        rally(1, 'iri', [1, 0]),
        rally(2, 'alg', [1, 1], true),
        rally(3, null, [1, 1], true),
      ],
      drafts: [],
      sets: [{ set_number: 1, winning_team_id: null, winning_rally_id: null }],
      selectedRallyId: 'r2',
      unnamed: new Map([['r1', '500']]),
      reasons: new Map([
        ['r2', { who: '下一球由 ALG 發球', how: null, short: '下一球由 ALG 發球' }],
      ]),
      checks: new Map([['r2', { state: 'conflict', text: '落點不一致：像是 IRI 得分' }]]),
    } as never,
  })
  return { wrapper, execute, selectRally, setPoint }
}

describe('the route of the points', () => {
  it('keeps each team on its side of the route after they changed sides', () => {
    const { wrapper } = show()
    expect(wrapper.findAll('.row').map(row => row.classes()[1])).toEqual(['home', 'away', 'nobody'])
    expect(wrapper.findAll('.point strong').map(score => score.text())).toEqual([
      '1:0',
      '1:1',
      '1:1',
    ])
    expect(wrapper.get('.swap').text()).toContain('左邊是 ALG')
  })

  it('shows which points do not fit the landing, and only them when asked', async () => {
    const { wrapper, selectRally, setPoint } = show()
    expect(wrapper.findAll('.conflict')).toHaveLength(1)
    expect(wrapper.get('.more').text()).toContain('像是 IRI 得分')
    await wrapper.findAll('.bar [aria-pressed]')[1]!.trigger('click')
    expect(wrapper.findAll('.row')).toHaveLength(1)
    await wrapper.get('.main').trigger('click')
    expect(selectRally).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2' }))
    await wrapper.get('.yes').trigger('click')
    expect(setPoint).toHaveBeenCalledWith('r2', 'left')
  })

  it('ends the set for the side of the court where that team stands', async () => {
    const { wrapper, execute } = show()
    const button = wrapper.findAll('button').find(item => item.text().includes('IRI 贏'))!
    await button.trigger('click')
    expect(execute).toHaveBeenCalledWith('segment.start-next-set', 'right')
  })
})
