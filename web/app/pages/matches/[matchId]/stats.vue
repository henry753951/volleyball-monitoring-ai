<script setup lang="ts">
import type { CoachMetric } from '~/lib/coachDomain'
import { stageLeaders } from '~/utils/stageHighlights'
import { leadingSide, stageScore, stageSets, stageTeamRows } from '~/utils/stagePresentation'

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const analyticsState = useCoachAnalytics(matchId)
const analytics = computed(() => analyticsState.data.value)
const coach = useCoachMatchState(matchId)
const match = computed(() => coach.data.value?.match ?? null)
/** After the match the sets won say more than the points of the last set. */
const score = computed(() => {
  const value = match.value ? stageScore(match.value, null) : null
  return value
    ? {
        ...value,
        home: { ...value.home, points: value.home.sets },
        away: { ...value.away, points: value.away.sets },
      }
    : null
})
const sets = computed(() =>
  match.value ? stageSets(match.value).filter(set => set.home + set.away > 0) : [],
)
const rows = computed(() =>
  match.value && analytics.value ? stageTeamRows(match.value, analytics.value) : [],
)
const share = (value: number, row: { home: number; away: number }) =>
  `${(value / Math.max(row.home, row.away, 1)) * 100}%`
const SHOWN_LEADERS = 6
const leaders = computed(() => {
  if (!match.value || !analytics.value) return null
  const { home, away } = stageLeaders(match.value, analytics.value)
  return { home: home.slice(0, SHOWN_LEADERS), away: away.slice(0, SHOWN_LEADERS) }
})
const labels: Record<string, string> = {
  rally_count: '回合',
  resolved_rally_win_rate: '已確認賽果比例',
  contact_event_count: '擊球事件',
  participant_event_count: '球員參與事件',
  court_position_samples: '球場位置樣本',
  complete_path_rate: '完整球路比例',
  identity_coverage: '球員識別覆蓋',
  action_samples: '動作分類樣本',
  human_ball_event_samples: '人工球種樣本',
}
const dependencyLabels: Record<string, string> = {
  analysis_result: '分析結果',
  contact_association: '擊球關聯',
  court_pos: '球場座標',
  immutable_submission: '已提交回合',
  manual_identity_mapping: '球員識別',
  provider_action_extension: '動作分類',
  human_ball_event: '人工球種標記',
  resolved_outcome: '已確認賽果',
}

const capabilities = computed(() => [
  { label: '人工球種', available: analytics.value?.feature_availability.ball_events ?? false },
  { label: '球員識別', available: analytics.value?.feature_availability.identity ?? false },
  { label: '球場座標', available: analytics.value?.feature_availability.court_positions ?? false },
  { label: '動作分類', available: analytics.value?.feature_availability.action ?? false },
])

function metricValue(key: string, metric: CoachMetric) {
  return key.endsWith('_rate') || key.endsWith('_coverage')
    ? `${(metric.value * 100).toFixed(1)}%`
    : new Intl.NumberFormat('zh-TW').format(metric.value)
}

function metricDependencies(metric: CoachMetric) {
  return (
    metric.feature_dependencies
      .map(dependency => dependencyLabels[dependency] ?? dependency)
      .join(' · ') || '—'
  )
}
</script>

<template>
  <section class="stats">
    <div v-if="analyticsState.pending.value" class="stats__wait" aria-busy="true" />
    <div v-else-if="!analytics" class="stats__state" role="alert">
      <p>統計載入失敗。{{ analyticsState.error.value?.message }}</p>
      <button type="button" @click="analyticsState.refresh">重試</button>
    </div>
    <template v-else>
      <MatchScoreStrip v-if="score" :score="score" :sets="sets" />
      <ul class="compare" aria-label="兩隊比較">
        <li v-for="row in rows" :key="row.label">
          <em>{{ row.label }}</em>
          <div
            v-for="side in ['home', 'away'] as const"
            :key="side"
            :class="[side, { ahead: (leadingSide(row) ?? side) === side }]"
          >
            <b
              >{{ row[side] }}<small v-if="row.unit">{{ row.unit }}</small></b
            ><span><i :style="{ width: share(row[side], row) }" /></span>
          </div>
        </li>
      </ul>

      <h2>得分排行</h2>
      <div class="leaders">
        <ol v-for="side in ['home', 'away'] as const" :key="side" :class="side">
          <li v-for="player in leaders?.[side] ?? []" :key="player.id">
            <b>{{ player.jersey }}</b
            ><strong>{{ player.name }}</strong
            ><span>殺球 {{ player.spikes }}　發球 {{ player.aces }}</span
            ><em>{{ player.points }}</em>
          </li>
          <li v-if="!leaders?.[side].length" class="none">還沒有得分紀錄</li>
        </ol>
      </div>

      <details>
        <summary>資料完整度</summary>
        <p>
          <span v-for="capability in capabilities" :key="capability.label"
            >{{ capability.label }}：{{ capability.available ? '有' : '沒有' }}</span
          >
        </p>
        <div class="table">
          <table>
            <thead>
              <tr>
                <th>指標</th>
                <th>結果</th>
                <th>樣本</th>
                <th>排除</th>
                <th>未知</th>
                <th>資料依據</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(metric, key) in analytics.metrics" :key="key">
                <th>{{ labels[String(key)] || key }}</th>
                <td class="metric-value">{{ metricValue(String(key), metric) }}</td>
                <td>{{ metric.sample_count }}</td>
                <td>{{ metric.excluded_count }}</td>
                <td>{{ metric.unknown_count }}</td>
                <td class="metric-dependencies">{{ metricDependencies(metric) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
  </section>
</template>

<style scoped>
.stats {
  height: 100%;
  overflow: hidden auto;
}
.stats__wait {
  height: 100%;
  background: var(--shade);
}
.stats__state {
  padding: 60px 22px;
  text-align: center;
}
.stats__state button {
  min-height: 44px;
  padding: 0 22px;
  border: 0;
  border-radius: 4px;
  background: var(--ink);
  color: var(--chalk);
  font-weight: 700;
}
.compare,
.leaders ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
.compare {
  max-width: 1080px;
  margin: 0 auto;
  padding: 14px 26px 0;
}
.compare li {
  position: relative;
  height: 62px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 170px;
  border-bottom: 1px solid var(--rule);
}
.compare div {
  display: flex;
  align-items: center;
  gap: 20px;
  color: var(--slate);
}
.compare .home {
  flex-direction: row-reverse;
}
.compare .ahead {
  color: var(--ink);
}
.compare b {
  width: 104px;
  flex: none;
  font-family: var(--figures);
  font-size: 1.75rem;
  font-variant-numeric: tabular-nums;
  font-weight: 560;
  white-space: nowrap;
}
.compare .home b {
  text-align: right;
}
.compare .ahead b {
  font-weight: 720;
}
.compare small {
  margin-left: 3px;
  font-size: 0.84rem;
  font-weight: 500;
}
.compare span {
  height: 6px;
  flex: 1;
  display: flex;
  overflow: hidden;
  border-radius: 3px;
  background: var(--shade);
}
.compare .home span {
  justify-content: flex-end;
}
.compare i {
  height: 100%;
  border-radius: 3px;
  background: var(--kit);
}
.compare em {
  position: absolute;
  inset: 0;
  color: var(--slate);
  font-size: 0.95rem;
  font-style: normal;
  line-height: 62px;
  text-align: center;
  pointer-events: none;
}
.stats h2 {
  max-width: 1028px;
  margin: 34px auto 10px;
  padding: 0 26px;
  font-size: 1.05rem;
  font-weight: 650;
}
.leaders {
  max-width: 1028px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 40px;
  margin: 0 auto;
  padding: 0 26px;
}
.leaders li {
  min-height: 56px;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto 48px;
  align-items: center;
  gap: 14px;
  border-top: 1px solid var(--rule);
}
.leaders li.none {
  display: flex;
  color: var(--slate);
}
.leaders b {
  border-left: 3px solid var(--kit);
  font-family: var(--figures);
  font-size: 1.15rem;
  font-weight: 660;
  line-height: 30px;
  text-align: center;
}
.leaders strong {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.leaders span {
  color: var(--slate);
  font-size: 0.88rem;
  white-space: nowrap;
}
.leaders em {
  font-family: var(--figures);
  font-size: 1.5rem;
  font-style: normal;
  font-weight: 700;
  text-align: right;
}
.stats details {
  max-width: 1028px;
  margin: 40px auto 28px;
  padding: 0 26px;
  border-top: 1px solid var(--rule);
}
.stats summary {
  min-height: 48px;
  display: list-item;
  padding-top: 14px;
  color: var(--slate);
  font-weight: 700;
  cursor: pointer;
}
.stats details p {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 26px;
  margin: 0 0 14px;
}
.table {
  overflow-x: auto;
}
.stats table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-size: 0.92rem;
  font-variant-numeric: tabular-nums;
}
.stats :is(th, td) {
  padding: 10px 12px 10px 0;
  border-bottom: 1px solid var(--rule);
  text-align: left;
}
@media (max-width: 860px) {
  .leaders {
    grid-template-columns: 1fr;
  }
  .compare b {
    width: 84px;
  }
}
</style>
