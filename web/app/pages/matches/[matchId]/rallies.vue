<script setup lang="ts">
import { MOMENT_LABELS, stageMoments, stageSheets, type StageMoment } from '~/utils/stageHighlights'
import { stageSets, stageTeams } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId)
const match = computed(() => coach.data.value?.match ?? null)
const teams = computed(() => (match.value ? stageTeams(match.value) : null))

type Filter = 'all' | StageMoment['kind']
const filter = ref<Filter>('all')
const moments = computed(() =>
  match.value && analytics.data.value ? stageMoments(match.value, analytics.data.value) : [],
)
const filters = computed(() => [
  { id: 'all' as const, label: '全部', count: match.value?.rallies.length ?? 0 },
  ...(['spike', 'ace', 'long'] as const).map(id => ({
    id,
    label: MOMENT_LABELS[id],
    count: moments.value.filter(moment => moment.kind === id).length,
  })),
])
const matching = computed(
  () =>
    new Set(
      moments.value.filter(moment => moment.kind === filter.value).map(moment => moment.rallyId),
    ),
)
const finished = computed(
  () =>
    new Set(
      (match.value?.rallies ?? [])
        .filter(rally => rally.submission.analysis?.status === 'completed')
        .map(rally => rally.id),
    ),
)
const waiting = computed(() => (match.value?.rallies.length ?? 0) - finished.value.size)
const sets = computed(() => {
  const results = new Map((match.value ? stageSets(match.value) : []).map(set => [set.number, set]))
  return (match.value ? stageSheets(match.value) : []).map(sheet => ({
    ...sheet,
    result: results.get(sheet.setNumber),
  }))
})
const open = (rallyId: string) => navigateTo(`/matches/${matchId.value}/replay/${rallyId}`)
</script>

<template>
  <section class="rally-page">
    <header>
      <div role="group" aria-label="篩選回合">
        <button
          v-for="item in filters"
          :key="item.id"
          type="button"
          :aria-pressed="filter === item.id"
          @click="filter = item.id"
        >
          {{ item.label }} <b>{{ item.count }}</b>
        </button>
      </div>
      <p v-if="teams">
        <i class="home" />{{ teams.home.name }}<i class="away" />{{ teams.away.name
        }}<i class="ball" />長回合
      </p>
    </header>
    <div class="rally-page__sets">
      <div v-if="coach.pending.value" class="wait" aria-busy="true" />
      <p v-else-if="!sets.length" class="empty">
        {{
          coach.error.value
            ? '回合載入失敗，會自動再試。'
            : '還沒有回合。標好第一個回合後，會出現在這裡。'
        }}
      </p>
      <section v-for="set in sets" v-else :key="set.setNumber">
        <h2>
          第 {{ set.setNumber }} 局<span v-if="set.result"
            >{{ set.result.home }}：{{ set.result.away }}</span
          >
        </h2>
        <Scoresheet
          :points="set.points"
          :enabled="finished"
          :state="id => ({ faded: filter !== 'all' && !matching.has(id) })"
          @pick="open"
        />
      </section>
      <p v-if="waiting > 0" class="hint">{{ waiting }} 個回合還在分析，完成後就能點開。</p>
    </div>
  </section>
</template>

<style scoped>
.rally-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.rally-page header {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 20px;
  padding: 6px 22px 6px 12px;
  border-bottom: 1px solid var(--rule);
}
.rally-page header button {
  min-height: 48px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--slate);
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
}
.rally-page header button b {
  font-family: var(--figures);
  font-weight: 700;
}
.rally-page header button[aria-pressed='true'] {
  color: var(--ink);
  box-shadow: inset 0 -2px var(--ink);
}
.rally-page header button:focus-visible {
  outline: 3px solid var(--ink) !important;
  outline-offset: -4px;
}
.rally-page header p {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--slate);
  font-size: 0.9rem;
}
.rally-page header i {
  width: 16px;
  height: 3px;
  margin-left: 12px;
  background: var(--home);
}
.rally-page header i.away {
  background: var(--away);
}
.rally-page header i.ball {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d9a800;
}
.rally-page__sets {
  --sheet-box: 54px;
  --sheet-cell: #fff;
  --sheet-hover: var(--shade);
  --sheet-note: var(--slate);
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  padding: 0 22px 28px;
}
.rally-page h2 {
  display: flex;
  align-items: baseline;
  gap: 16px;
  margin: 24px 0 12px;
  font-size: 1.15rem;
  font-weight: 750;
}
.rally-page h2 span {
  font-family: var(--figures);
  font-size: 1.3rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.rally-page :deep(.faded) {
  opacity: 0.16;
}
.empty {
  padding: 60px 0;
  text-align: center;
}
.hint {
  color: var(--slate);
}
.wait {
  height: 300px;
  margin-top: 24px;
  background: var(--shade);
}
</style>
