<script setup lang="ts">
import { ChevronRight, ThumbsUp, TriangleAlert } from 'lucide-vue-next'
import type { CoachRouteMapSideLabel } from '~/components/coach/BallRouteMap.vue'
import { isIn, type ZoneSpot } from '~/utils/court/courtZones'
import { hitVar } from '~/utils/replay/hitColors'
import {
  hitKindLabel,
  hitKindOrder,
  toPlayerActionEvent,
  type MatchHit,
} from '~/utils/coach/playerBoard'
import {
  ENOUGH_DECIDED,
  landingSpots,
  hitsOf,
  reportFigure,
  reportFigureKeys,
  reportVerdict,
  type Endings,
  type PairGroup,
} from '~/utils/scout/scoutReport'
import type { LandingView } from './LandingCourt.vue'

/** One player, or a whole team: a sentence, a few figures, where the balls go, and who with. */
const props = defineProps<{
  subject: {
    key: string
    number: string | null
    side: 'home' | 'away'
    hits: readonly MatchHit[]
  }
  opponent: { name: string; side: 'home' | 'away' }
  own: string
  endings: Endings
  labels: ReadonlyMap<string, string>
  /** Nobody else in the team made more points. */
  best: boolean
  pairs: readonly PairGroup[]
  playerOf: (id: string) => { jersey: string; name: string } | null
  /** The same person in every set; empty when only one set is shown. */
  sets: readonly { number: number; hits: readonly MatchHit[] }[]
  /** For a team: the balls that the others won with. */
  weak: ZoneSpot[] | null
}>()
const emit = defineEmits<{ film: [key: string]; set: [number: number] }>()
const page = ref('sum')

const keys = computed(() => reportFigureKeys(props.subject.hits, props.endings))
const figures = computed(() =>
  keys.value.map(key => reportFigure(props.subject.hits, key, props.endings)),
)
/** What the attackers made of the sets of this player. */
const afterSet = computed(() => {
  const group = props.pairs.find(item => item.role === 'to')
  const pairs = [...(group?.known ?? []), ...(group?.rest ?? [])]
  const sum = (key: 'won' | 'lost') => pairs.reduce((total, pair) => total + pair[key], 0)
  const [won, lost] = [sum('won'), sum('lost')]
  const decided = won + lost
  return {
    total: group?.total ?? 0,
    won,
    lost,
    rate: decided >= ENOUGH_DECIDED ? Math.round((won / decided) * 100) : null,
  }
})
const verdict = computed(() =>
  reportVerdict(props.subject.hits, props.endings, { best: props.best, afterSet: afterSet.value }),
)

const ENOUGH_SPOTS = 5
const views = computed<LandingView[]>(() => {
  const view = (key: string, label: string): LandingView => ({
    value: key,
    label,
    facing: 'hitter',
    spots: landingSpots(hitsOf(props.subject.hits, key, props.endings), props.endings),
  })
  return [
    view('spike', '殺球'),
    view('serve', '發球'),
    ...(props.weak
      ? [{ value: 'weak', label: '丟分', facing: 'defender', spots: props.weak } as LandingView]
      : []),
  ].filter(item => item.spots.filter(isIn).length >= ENOUGH_SPOTS)
})

const ENOUGH_PAIRS = 2
const enough = (group: PairGroup) =>
  group.known.reduce((sum, pair) => sum + pair.rows.length, 0) >= ENOUGH_PAIRS
/** Of a setter: whom they set. Of everybody else: who sets to them. The rest waits under 更多. */
const mainPairs = computed(() => {
  const groups = props.pairs.filter(enough)
  const [most] = groups.toSorted((left, right) => right.total - left.total)
  const first = most?.role === 'to' ? most : (groups.find(group => group.role === 'from') ?? most)
  return first ? [first] : []
})
const otherPairs = computed(() => props.pairs.filter(group => !mainPairs.value.includes(group)))

const setRows = computed(() =>
  figures.value.map(item => ({
    key: item.key,
    label: item.label,
    cells: props.sets.map(set => {
      const own = reportFigure(set.hits, item.key, props.endings)
      if (own.unit === '%') return `${own.value}%`
      if (item.unit !== '%') return own.value
      const won = own.count ? set.hits.filter(hit => hit.action_key === item.key) : []
      const decided = won.filter(hit => hit.outcome !== 'unknown')
      return decided.length
        ? `${decided.filter(hit => hit.outcome === 'won').length}/${decided.length}`
        : '–'
    }),
  })),
)

const kinds = computed(() => {
  const counts = new Map<string, number>()
  for (const hit of props.subject.hits)
    counts.set(hit.action_key, (counts.get(hit.action_key) ?? 0) + 1)
  return [
    { key: 'all', label: '全部觸球', count: props.subject.hits.length },
    ...[...counts]
      .map(([key, count]) => ({ key, label: hitKindLabel(key), count }))
      .toSorted((left, right) => hitKindOrder(left.key) - hitKindOrder(right.key)),
  ]
})

/* The routes on the whole court. Teams change ends, so all of them are turned the same way. */
const turned = (point: { x: number; y: number } | null) =>
  point && { x: 1 - point.x, y: 1 - point.y }
const routeKind = ref('')
const routeKinds = computed(() =>
  kinds.value.filter(item => ['spike', 'serve'].includes(item.key) || item.key === 'all'),
)
const route = computed({
  get: () =>
    routeKinds.value.some(item => item.key === routeKind.value)
      ? routeKind.value
      : (routeKinds.value.find(item => item.key === 'spike')?.key ?? 'all'),
  set: value => (routeKind.value = value),
})
const routes = computed(() =>
  hitsOf(props.subject.hits, route.value, props.endings).map(hit => {
    const event = toPlayerActionEvent(hit, props.labels)
    return event.courtSide === 'right'
      ? {
          ...event,
          courtSide: 'left' as const,
          routeStart: turned(event.routeStart),
          routeEnd: turned(event.routeEnd),
        }
      : event
  }),
)
const sideLabels = computed<{ left: CoachRouteMapSideLabel; right: CoachRouteMapSideLabel }>(
  () => ({
    left: {
      teamShortName: props.own,
      teamName: props.own,
      tone: props.subject.side === 'away' ? 'red' : 'blue',
    },
    right: {
      teamShortName: props.opponent.name,
      teamName: props.opponent.name,
      tone: props.opponent.side === 'away' ? 'red' : 'blue',
    },
  }),
)
const pages = computed(() => [
  { value: 'sum', label: '重點' },
  ...(routes.value.length ? [{ value: 'routes', label: '球路' }] : []),
  { value: 'kinds', label: '每一種球' },
])
</script>

<template>
  <article class="report">
    <div class="report__top">
      <UiTabs
        v-model="page"
        class="report__pages"
        variant="line"
        as="filter"
        :options="pages"
        aria-label="看什麼"
      />
      <div v-if="page === 'sum' && (verdict.good || verdict.bad)" class="report__verdict">
        <button
          v-if="verdict.good"
          type="button"
          class="good"
          @click="emit('film', verdict.good.key)"
        >
          <ThumbsUp :size="20" aria-hidden="true" /><span class="sr-only">做得好：</span
          >{{ verdict.good.text }}
        </button>
        <button v-if="verdict.bad" type="button" class="bad" @click="emit('film', verdict.bad.key)">
          <TriangleAlert :size="20" aria-hidden="true" /><span class="sr-only">要注意：</span
          >{{ verdict.bad.text }}
        </button>
      </div>
    </div>

    <CoachStatsFigureRow
      v-if="page === 'sum' && figures.length"
      :figures="figures"
      @pick="emit('film', $event)"
    />

    <div v-if="page === 'sum'" class="report__board" :class="{ single: !views.length }">
      <CoachStatsLandingCourt
        v-if="views.length"
        :views="views"
        :hitter="{ name: subject.number ? `${subject.number} 號` : own, side: subject.side }"
        :defender="opponent"
        @pick="(view, zone) => emit('film', `${view}@${zone}`)"
      />
      <div class="report__side">
        <CoachStatsPairList
          v-for="group in mainPairs"
          :key="group.role"
          :group="group"
          :number="subject.number ?? ''"
          :side="subject.side"
          :player-of="playerOf"
          @pick="emit('film', `${group.role}:${$event}`)"
        />
        <section v-if="sets.length > 1 && setRows.length" class="sets">
          <h3>每一局</h3>
          <div class="sets__table" :style="{ '--n': sets.length }">
            <span />
            <button
              v-for="set in sets"
              :key="set.number"
              type="button"
              :aria-label="`只看第 ${set.number} 局`"
              @click="emit('set', set.number)"
            >
              第 {{ set.number }} 局
            </button>
            <template v-for="row in setRows" :key="row.key">
              <span>{{ row.label }}</span>
              <b v-for="(cell, index) in row.cells" :key="index">{{ cell }}</b>
            </template>
          </div>
        </section>
      </div>
    </div>

    <template v-if="page === 'kinds'">
      <section>
        <h3>每一種球</h3>
        <div class="kinds">
          <button
            v-for="item in kinds"
            :key="item.key"
            type="button"
            @click="emit('film', item.key)"
          >
            <i v-if="item.key !== 'all'" :style="{ background: hitVar(item.key) }" />{{ item.label
            }}<b>{{ item.count }}</b
            ><ChevronRight :size="16" aria-hidden="true" />
          </button>
        </div>
      </section>
      <CoachStatsPairList
        v-for="group in otherPairs"
        :key="group.role"
        :group="group"
        :number="subject.number ?? ''"
        :side="subject.side"
        :player-of="playerOf"
        @pick="emit('film', `${group.role}:${$event}`)"
      />
      <slot name="more" />
    </template>
    <section v-if="page === 'routes' && routes.length">
      <header class="routes">
        <h3>球的路線</h3>
        <UiTabs
          v-model="route"
          as="filter"
          :options="routeKinds.map(item => ({ value: item.key, label: item.label }))"
          aria-label="哪些球的路線"
        />
      </header>
      <CoachBallRouteMap
        :events="routes"
        label="球的路線"
        :side-labels="sideLabels"
        :start-with="routes.length > 60 ? 'landings' : 'routes'"
        @select="emit('film', `hit:${$event.id}`)"
      />
    </section>
  </article>
</template>

<style scoped>
.report {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s4);
}
.report__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--s6);
}
.report__verdict {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s6);
}
.report__verdict button {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-xl);
  font-weight: var(--weight-strong);
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
}
.report__verdict svg {
  flex: none;
}
.report__verdict .good svg {
  color: var(--good);
}
.report__verdict .bad svg {
  color: var(--warn);
}
.report__board {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: var(--s5) var(--s6);
  margin-top: var(--s2);
}
.report__board.single {
  grid-template-columns: minmax(0, 1fr);
}
.report__side {
  min-width: 0;
  display: grid;
  gap: var(--s5);
}
.single .report__side {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: var(--s5) var(--s6);
}
.report h3 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.sets__table {
  display: grid;
  grid-template-columns: minmax(84px, 1.2fr) repeat(var(--n), minmax(0, 1fr));
  align-items: center;
  font-size: var(--text-md);
}
.sets__table > * {
  min-height: 40px;
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--line);
}
.sets__table > span:first-child {
  min-height: var(--tap);
}
.sets__table > span {
  color: var(--text-2);
}
.sets__table b {
  justify-content: flex-end;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-strong);
}
.sets__table button {
  min-height: var(--tap);
  justify-content: flex-end;
  padding: 0;
  border-width: 0 0 1px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-sm);
  cursor: pointer;
}
.kinds {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: var(--s2);
  margin-top: var(--s3);
}
.kinds button {
  min-height: var(--tap-lg);
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: 0 var(--s2) 0 var(--s4);
  border: 0;
  border-radius: var(--r2);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: var(--text-md);
  cursor: pointer;
}
.kinds button:active {
  background: var(--surface-3);
}
.kinds i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
.kinds b {
  margin-left: auto;
  font-family: var(--figures);
  font-size: var(--text-lg);
}
.kinds svg {
  color: var(--text-2);
}
.routes {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin-bottom: var(--s3);
}
/* What belongs together arrives together, from top to bottom. */
@media (prefers-reduced-motion: no-preference) {
  .report > * {
    animation: report-in 260ms var(--ease-out) backwards;
  }
  .report > :nth-child(2) {
    animation-delay: 30ms;
  }
  .report > :nth-child(n + 3) {
    animation-delay: 60ms;
  }
}
@keyframes report-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
@media (max-width: 760px) {
  .report {
    gap: var(--s3);
  }
  .report__board {
    grid-template-columns: minmax(0, 1fr);
  }
  .report__top {
    display: contents;
  }
  .report__pages {
    position: sticky;
    z-index: 2;
    top: 0;
    background: var(--bg);
  }
  .report__verdict {
    display: grid;
  }
  .report__verdict button {
    min-height: 34px;
    font-size: var(--text-base);
  }
}
</style>
