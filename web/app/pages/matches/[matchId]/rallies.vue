<script setup lang="ts">
import { MOMENT_LABELS, stageMoments, stageSheets, type StageMoment } from '~/utils/stageHighlights'
import { stageSets, stageTeams } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const coach = useCoachMatchState(matchId)
const analytics = useCoachAnalytics(matchId, { profile: 'summary' })
const match = computed(() => coach.data.value?.match ?? null)
const teams = computed(() => (match.value ? stageTeams(match.value) : null))

const KINDS = ['spike', 'ace', 'long'] as const satisfies readonly StageMoment['kind'][]
/** Kept in the address, so the way back from a replay shows the same rallies. */
const show = useMatchChoice('show', value => (KINDS as readonly string[]).includes(value))
const filter = computed({
  get: () => show.value ?? 'all',
  set: value => (show.value = value === 'all' ? null : value),
})
const moments = computed(() =>
  match.value && analytics.data.value ? stageMoments(match.value, analytics.data.value) : null,
)
const filters = computed(() => [
  { value: 'all', label: '全部', count: match.value?.rallies.length },
  ...KINDS.map(id => ({
    value: id,
    label: MOMENT_LABELS[id],
    // Unknown is not zero.
    count: moments.value?.filter(moment => moment.kind === id).length,
  })),
])
/** Null shows every rally, also while the figures are still on their way. */
const matching = computed(() =>
  show.value && moments.value
    ? new Set(
        moments.value.filter(moment => moment.kind === show.value).map(moment => moment.rallyId),
      )
    : null,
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
const open = (rallyId: string) =>
  navigateTo({
    path: `/matches/${matchId.value}/replay/${rallyId}`,
    query: { from: 'rallies', ...(show.value ? { show: show.value } : {}) },
  })
const sheets = useTemplateRef<HTMLElement>('sheets')
useKeptScroll(`rallies:${matchId.value}`, sheets)
</script>

<template>
  <section class="rally-page">
    <h1 class="page-heading" tabindex="-1">回合</h1>
    <header>
      <UiTabs
        v-model="filter"
        as="filter"
        variant="line"
        :options="filters"
        aria-label="篩選回合"
      />
      <p v-if="teams">
        <span><i class="home" />{{ teams.home.name }}</span
        ><span><i class="away" />{{ teams.away.name }}</span
        ><span><i class="ball" />{{ MOMENT_LABELS.long }}</span>
      </p>
    </header>
    <div v-if="sets.length" ref="sheets" class="rally-page__sets">
      <section v-for="set in sets" :key="set.setNumber">
        <h2>
          第 {{ set.setNumber }} 局<span v-if="set.result"
            ><b :class="{ lost: set.result.winner === 'away' }">{{ set.result.home }}</b
            >:<b :class="{ lost: set.result.winner === 'home' }">{{ set.result.away }}</b></span
          >
        </h2>
        <Scoresheet
          :points="set.points"
          :enabled="finished"
          :state="id => ({ faded: matching !== null && !matching.has(id) })"
          @pick="open"
        />
      </section>
      <p v-if="waiting > 0" class="hint">{{ waiting }} 個回合還在分析，完成後就能點開。</p>
    </div>
    <UiState
      v-else-if="!match && coach.error.value"
      kind="error"
      title="回合讀不到"
      :line="coach.error.value.message"
      :error="coach.error.value"
      :retrying="coach.refreshing.value"
      @retry="coach.refresh"
    />
    <div v-else-if="coach.pending.value" class="rally-page__sets rally-page__wait">
      <UiSkeleton shape="sheet" :count="44" />
      <UiSkeleton shape="sheet" :count="44" />
    </div>
    <UiState v-else-if="match" title="還沒有回合" line="標好第一個回合後，會出現在這裡。" />
    <UiState v-else title="找不到場次" line="它可能已經刪除。">
      <UiButton to="/">回場次列表</UiButton>
    </UiState>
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
  align-items: center;
  justify-content: space-between;
  gap: 0 var(--s5);
  padding: 0 var(--gutter) 0 var(--s2);
  border-bottom: 1px solid var(--line);
}
.rally-page header p {
  min-width: 0;
  display: flex;
  gap: var(--s4);
  margin: 0;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-md);
  white-space: nowrap;
}
.rally-page header p span {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
}
.rally-page header i {
  width: 16px;
  height: 3px;
  flex: none;
  background: var(--home);
}
.rally-page header i.away {
  background: var(--away);
}
.rally-page header i.ball {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ball);
  box-shadow: 0 0 0 1px #0b0d1040;
}
.rally-page__sets {
  --sheet-box: 54px;
  min-height: 0;
  flex: 1;
  overflow: hidden auto;
  padding: 0 var(--gutter) var(--s5);
}
.rally-page__wait {
  display: grid;
  align-content: start;
  gap: var(--s6);
  padding-top: 56px;
}
.rally-page h2 {
  display: flex;
  align-items: baseline;
  gap: var(--s4);
  margin: var(--s5) 0 var(--s3);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  line-height: 1.4;
}
.rally-page h2 span {
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
}
.rally-page h2 b {
  font-weight: var(--weight-figure);
}
.rally-page h2 b.lost {
  color: var(--text-2);
}
.hint {
  color: var(--text-2);
  font-size: var(--text-md);
}
@media (max-width: 860px) {
  .rally-page header p {
    display: none;
  }
}
</style>
