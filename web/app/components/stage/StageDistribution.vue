<script setup lang="ts">
import { computed } from 'vue'
import { fraction } from '~/utils/scoutDisplay'
import { ArrowRight } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { distributionView, type DistributionScene } from '~/utils/stageDistribution'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: DistributionScene
}>()
const teams = computed(() => distributionView(props.scene, props.match, props.analytics))
</script>

<template>
  <section class="distribution-picture" aria-label="舉球分配">
    <header>
      <h1>舉球分配</h1>
      <p>接發後第一波</p>
    </header>
    <div class="comparison">
      <section v-for="team in teams" :key="team.side" :class="team.side">
        <h2>
          <i aria-hidden="true" /><span>{{ team.name }}</span>
        </h2>
        <template v-if="team.stats && team.rows.length">
          <div class="summary">
            <strong>已知 {{ team.stats.known }} / {{ team.stats.total }} 次</strong>
            <span
              >人工 {{ team.stats.manual }} · 推測 {{ team.stats.known - team.stats.manual }} · 未知
              {{ team.stats.total - team.stats.known }}</span
            >
          </div>
          <div class="pass labels">
            <span>舉球者</span><span aria-hidden="true" /><span>傳給</span><span>次數</span
            ><span>占比</span>
          </div>
          <div v-for="(row, index) in team.rows" :key="index" class="pass row">
            <span>{{ row.setter }}</span>
            <ArrowRight aria-hidden="true" :size="32" />
            <span>{{ row.target }}</span>
            <span>{{ row.count }} / {{ row.choices }}</span>
            <b>{{ fraction(row.count / row.choices) }}</b>
            <i aria-hidden="true" :style="{ width: (100 * row.count) / row.choices + '%' }" />
          </div>
        </template>
        <p v-else-if="team.stats" class="empty">
          有 {{ team.stats.total }} 次舉球，還無法確認傳球組合
        </p>
        <p v-else class="empty">尚無可顯示的舉球資料</p>
      </section>
    </div>
    <footer>每隊前四組 · 占比只計這位舉球者傳球對象已知的次數</footer>
  </section>
</template>

<style scoped>
.distribution-picture {
  position: absolute;
  inset: 90px 106px 74px;
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 44px;
  font-variant-numeric: tabular-nums;
}
.distribution-picture header,
.summary,
h2 {
  display: flex;
  align-items: center;
  gap: 24px;
}
.distribution-picture header {
  align-items: baseline;
}
h1,
h2,
p {
  margin: 0;
  line-height: 1.15;
}
h1 {
  font-size: 76px;
  font-weight: 800;
}
header p,
.summary span,
.labels,
footer,
.empty {
  color: var(--mist);
  font-size: 30px;
}
.comparison {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 72px;
}
.home {
  --kit: var(--home);
}
.away {
  --kit: var(--away);
}
h2 {
  font-size: 56px;
  font-weight: 720;
  gap: 18px;
}
h2 i {
  width: 12px;
  height: 58px;
  flex: none;
  background: var(--kit);
}
h2 span,
.pass span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.summary {
  justify-content: space-between;
  margin: 18px 0 32px;
  font-size: 34px;
  line-height: 1.3;
}
.summary span {
  font-size: 26px;
}
.pass {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 48px minmax(0, 1fr) 146px 148px;
  gap: 10px;
  align-items: center;
  line-height: 1.2;
}
.labels {
  font-size: 28px;
  padding-bottom: 15px;
}
.pass > :nth-child(4),
.pass > :nth-child(5) {
  text-align: right;
}
.row {
  position: relative;
  min-height: 106px;
  border-top: 2px solid var(--line-2);
  font-size: 34px;
  font-weight: 620;
}
.row > :is(:first-child, :nth-child(3)) {
  white-space: normal;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  text-wrap: balance;
}
.row > :nth-child(4) {
  color: var(--mist);
  font-size: 28px;
}
.row b {
  font-size: 38px;
}
.row svg {
  color: var(--kit);
}
.row i {
  position: absolute;
  top: -2px;
  left: 0;
  height: 5px;
  background: var(--kit);
}
.empty {
  margin-top: 64px;
  line-height: 1.5;
}
footer {
  font-size: 27px;
}
</style>
