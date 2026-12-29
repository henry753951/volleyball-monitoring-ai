import { flushPromises, mount } from '@vue/test-utils'
import {
  computed,
  defineComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Players from '~/pages/matches/[matchId]/players.vue'
import type { FilmBall } from '~/utils/scout/scoutReport'
import CoachHighlightExport from './HighlightExport.vue'
import FilmLayer from '../coach-stats/FilmLayer.vue'
import UiButton from '../ui/Button.vue'

const hash = vi.hoisted(() => vi.fn(async () => 'a'.repeat(64)))
vi.mock('~/utils/coach/coachHighlightFingerprint', async load => ({
  ...(await load<typeof import('~/utils/coach/coachHighlightFingerprint')>()),
  coachHighlightFingerprint: hash,
}))
const send = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({
    status: 'completed',
    total_events: 1,
    download_url: '/movie.mp4',
    download_filename: 'movie.mp4',
  }),
)
beforeEach(() => {
  vi.stubGlobal('fetch', send)
})
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})
const movie = defineComponent({
  props: ['rallyId', 'at', 'until', 'analytics', 'focus'],
  template: '<div />',
})
function showPlayer() {
  const film = ref<string | null>('points')
  const choices = {
    player: ref('a'),
    'players-set': ref<string | null>(null),
  }
  const rallies = ['r1', 'r2', 'r3', 'r4', 'r5'].map((id, index) => ({
    id,
    scoring_team_id: index === 3 ? 'other' : 'ours',
    submission: {
      left_team_id: 'ours',
      right_team_id: 'other',
      clip: { status: 'completed', id: 'clip-' + id, duration_us: '9000000' },
    },
  }))
  const hit = (id: string, rally: number, won: boolean, actor = 'a') => ({
    id,
    roster_entry_id: actor,
    rally_id: 'r' + rally,
    team_id: 'ours',
    set_number: rally === 5 ? 2 : 1,
    rally_ordinal: rally === 5 ? 1 : rally,
    action_key: rally === 5 ? 'serve' : 'spike',
    wins_rally: won,
    outcome: 'won',
    track_id: null,
    anchor_time_us: won ? '3000000' : '1000000',
  })
  const analytics = ref({
    match: { id: 'm' },
    teams: [{ id: 'ours', name: 'Home' }],
    players: ['a', 'b', 'c'].map(id => ({
      name: id,
      roster_entry_id: id,
      team_id: 'ours',
      jersey_number: id,
    })),
    action_events: [
      hit('earlier', 1, false),
      hit('kill', 1, true),
      hit('teammate', 2, true, 'b'),
      hit('assisted', 2, false),
      { ...hit('mistake', 3, true), outcome: 'lost' },
      hit('wrong-team', 4, true),
      hit('ace', 5, true),
      hit('no-point', 3, false, 'c'),
    ],
  })
  const match = ref({ match: { id: 'm', rallies } })
  const correction = {
    availableIds: ref(null),
    unnamedSeen: ref(false),
    actorId: ref(null),
    pending: ref(false),
    error: ref(null),
  }
  for (const [key, value] of Object.entries({
    computed,
    ref,
    shallowRef,
    watch,
    nextTick,
    onMounted,
    onBeforeUnmount,
    useTemplateRef,
    useScoutFilm: () => ({
      film,
      open: (key: string) => (film.value = key),
      close: () => (film.value = null),
    }),
    useScouting: () => ({ rows: ref([]), error: ref(null) }),
    requestAnimationFrame: vi.fn(),
    useRoute: () => ({ query: {}, params: { matchId: 'm' } }),
    useRouter: () => ({}),
    useMatchChoice: (key: keyof typeof choices) => choices[key] ?? ref(null),
    useCoachAnalytics: () => ({ data: analytics }),
    useCoachMatchState: () => ({ data: match }),
    useNextClips: () => undefined,
    useRallyReplay: () => ({ replay: ref(null), pending: ref(false), error: ref(null) }),
    useKeptScroll: vi.fn(),
    useState: () => ref(null),
    useHitActorCorrection: () => correction,
  }))
    vi.stubGlobal(key, value)
  const view = mount(Players, {
    global: {
      components: {
        CoachHighlightExport,
        UiButton,
        WatchRallyPlayer: movie,
        CoachStatsFilmLayer: FilmLayer,
      },
      stubs: {
        UiTabs: true,
        CoachStatsPlayerPicker: true,
        CoachStatsPlayerReport: true,
        CoachStatsNamePeople: true,
        CoachStatsShirt: true,
        UiState: true,
        UiIconButton: true,
        CoachEventReplayDialog: true,
        UiSkeleton: true,
      },
    },
  })
  const ids = () => (view.getComponent(FilmLayer).props('balls') as FilmBall[]).map(ball => ball.id)
  const choose = async (key: string) => {
    film.value = key
    await nextTick()
  }
  return { view, ids, choose, choices, match }
}
function posted() {
  const body = JSON.parse(String(send.mock.calls[0]![1].body))
  return {
    filter: body.filter_label,
    ids: body.events.map((event: { event_id: string }) => event.event_id),
  }
}
it('plays and exports only the selected scorer’s winning contact in set order', async () => {
  const { view, ids, choices } = showPlayer()
  expect(ids()).toEqual(['kill', 'ace'])
  expect(view.getComponent(movie).props()).toMatchObject({
    focus: 'a',
    rallyId: 'r1',
    at: 3,
    until: null,
  })
  expect(view.get('.highlight-export button').text()).toBe('做成精彩影片')
  await view.get('.highlight-export button').trigger('click')
  await flushPromises()
  expect(posted()).toEqual({ filter: '得分精華', ids: ['kill', 'ace'] })
  expect(view.get('.highlight-export a').text()).toBe('下載精彩影片')
  view.getComponent(movie).vm.$emit('ended')
  await nextTick()
  expect(view.getComponent(movie).props('rallyId')).toBe('r5')
  choices['players-set'].value = '1'
  await nextTick()
  expect(ids()).toEqual(['kill'])
  expect(view.find('.highlight-export a').exists()).toBe(false)
  view.unmount()
})
it('preserves mistakes and other touches in the separate manual export and resets the preview', async () => {
  const { view, ids, choose } = showPlayer()
  await choose('all')
  expect(ids()).toEqual(['earlier', 'kill', 'assisted', 'mistake', 'wrong-team', 'ace'])
  expect(view.getComponent(movie).props()).toMatchObject({ at: 1, until: 4.5, analytics: null })
  expect(view.get('.highlight-export button').text()).toBe('匯出選取片段')
  await view.get('.highlight-export button').trigger('click')
  await flushPromises()
  expect(posted()).toEqual({ filter: '全部觸球', ids: ids() })
  expect(view.get('.highlight-export a').text()).toBe('下載選取片段')
  await choose('points')
  expect(view.getComponent(movie).props('at')).toBe(3)
  view.unmount()
})
it('does not substitute another player or manual clips when no points are confirmed', async () => {
  const { view, choices, choose, ids, match } = showPlayer()
  await choose('points')
  choices.player.value = 'b'
  await nextTick()
  expect(ids()).toEqual(['teammate'])
  choices.player.value = 'c'
  await nextTick()
  expect(view.findComponent(movie).exists()).toBe(false)
  expect(view.find('.highlight-export button').exists()).toBe(false)
  choices.player.value = 'a'
  match.value.match.id = 'another'
  await nextTick()
  expect(view.findComponent(movie).exists()).toBe(false)
  expect(send).not.toHaveBeenCalled()
  view.unmount()
})
it('does not send stale clips if the selection changes during hashing', async () => {
  let finish!: (s: string) => void
  hash.mockImplementationOnce(
    () =>
      new Promise<string>(resolve => {
        finish = resolve
      }),
  )
  const { view, choose } = showPlayer()
  await view.get('.highlight-export button').trigger('click')
  await choose('all')
  finish('old')
  await flushPromises()
  expect(send).not.toHaveBeenCalled()
  expect(view.get('.highlight-export button').attributes('disabled')).toBeUndefined()
  view.unmount()
})

it('checks the scoring set again at the export boundary and omits unavailable clips', async () => {
  const events = ['error', 'point', 'missing'].map(
    id =>
      ({
        id,
        rallyId: id,
        anchorTimeUs: '1000000',
        setNumber: 1,
        rallyOrdinal: 1,
        actionKey: 'spike',
        actionLabel: '扣球',
      }) as CoachPlayerActionEvent,
  )
  const view = mount(CoachHighlightExport, {
    props: {
      matchId: 'm',
      subjectLabel: 'Player',
      filterLabel: '得分精華',
      events,
      winningIds: new Set(['point', 'missing']),
      replays: new Map(
        ['point', 'error'].map(id => [id, { clip: { id, duration_us: '9999999' } }]),
      ),
    },
    global: { components: { UiButton } },
  })
  expect(view.text()).toContain('有影片 1／2 段')
  await view.get('button').trigger('click')
  await flushPromises()
  expect(posted().ids).toEqual(['point'])
  await view.setProps({ winningIds: new Set<string>() })
  expect(view.get('button').attributes('disabled')).toBeDefined()
  view.unmount()
})
