<script setup lang="ts">
import { Plus, Columns2 } from 'lucide-vue-next'
import { SET_COLUMNS, matchListRows } from '~/utils/match/matchList'

definePageMeta({ layout: 'coach' })
useHead({ title: '場次 · VollyAI' })

const compare = useRuntimeConfig().public.comparisonEnabled
const viewerState = useViewerState()
const list = useMatches()
list.keepFresh()

const rows = computed(() => matchListRows(list.matches.value))
const loggedOut = computed(
  () => viewerState.checked.value && !viewerState.viewer.value && !viewerState.error.value,
)
/** Only these may create a match; the server refuses the others. */
const mayAdd = computed(() =>
  ['ADMIN', 'OPERATOR'].includes(viewerState.viewer.value?.role.toUpperCase() ?? ''),
)
const dataTime = computed(() =>
  list.lastUpdatedAt.value
    ? new Intl.DateTimeFormat('zh-TW', {
        hour: '2-digit',
        hourCycle: 'h23',
        minute: '2-digit',
      }).format(list.lastUpdatedAt.value)
    : '',
)
/** The rows arrive one after another only the first time, not on every way back. */
const arriving = useState('home-list-arriving', () => true)
onBeforeUnmount(() => (arriving.value = !list.loaded.value))

const scroller = useTemplateRef<HTMLElement>('scroller')
useKeptScroll('home', scroller)
</script>

<template>
  <section class="home">
    <h1 class="page-heading" tabindex="-1">場次</h1>
    <UiState v-if="loggedOut" title="請先登入" line="登入後就能看到場次。">
      <UiButton to="/login">登入</UiButton>
    </UiState>
    <div v-else-if="!list.loaded.value && !list.error.value" class="home__page">
      <div class="home__head" aria-hidden="true" />
      <UiSkeleton :count="6" row="89px" />
    </div>
    <UiState
      v-else-if="!list.loaded.value"
      kind="error"
      title="場次讀不到"
      :line="list.error.value?.message"
      :error="list.error.value"
      :retrying="list.pending.value"
      @retry="list.refresh"
    />
    <UiState
      v-else-if="!rows.length"
      title="還沒有場次"
      line="上傳一場影片，或開始直播，其他的會自己完成。"
    >
      <UiButton v-if="mayAdd" to="/matches/new">新增場次</UiButton>
    </UiState>
    <div v-else ref="scroller" class="home__scroll">
      <div class="home__page">
        <div v-if="list.error.value" class="home__old" role="status">
          <p>沒有連線，顯示 {{ dataTime }} 的資料</p>
          <UiButton variant="secondary" :loading="list.pending.value" @click="list.refresh"
            >重試</UiButton
          >
        </div>
        <div v-if="mayAdd || compare" class="home__add">
          <UiButton v-if="compare" variant="secondary" to="/experiments/compare"
            ><Columns2 :size="16" />實驗 · 擊球對照</UiButton
          >
          <UiButton v-if="mayAdd" to="/matches/new"><Plus :size="18" />新增場次</UiButton>
        </div>
        <div class="home__head" aria-hidden="true">
          <span>狀態</span><span class="teams">對戰</span><span class="won">局數</span
          ><span v-for="n in SET_COLUMNS" :key="n">{{ n }}</span>
        </div>
        <ol :class="{ arriving }">
          <li v-for="(row, index) in rows" :key="row.id" :style="{ '--n': Math.min(index, 8) }">
            <MatchRow :row="row" />
          </li>
        </ol>
      </div>
    </div>
  </section>
</template>

<style scoped>
.home {
  --match-columns: 124px minmax(150px, 1fr) minmax(0, 1.15fr) 40px repeat(5, minmax(34px, 44px));
  height: 100%;
}
.home__scroll {
  height: 100%;
  overflow: hidden auto;
}
.home__page {
  width: min(100%, 1280px);
  box-sizing: border-box;
  margin: 0 auto;
  padding: var(--s3) max(var(--gutter), env(safe-area-inset-right)) var(--s6)
    max(var(--gutter), env(safe-area-inset-left));
}
.home ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.home__add {
  display: flex;
  gap: var(--s2);
  flex-wrap: wrap;
  justify-content: flex-end;
  padding-bottom: var(--s2);
}
.home__head {
  height: 32px;
  display: grid;
  grid-template-columns: var(--match-columns);
  align-items: center;
  padding-right: 116px;
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
  font-size: var(--text-xs);
  text-align: right;
}
.home__head span:first-child {
  padding-left: var(--s2);
  text-align: left;
}
.home__head .teams {
  text-align: left;
}
.home__head .won {
  grid-column: 4;
}
.home__old {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  margin-bottom: var(--s2);
  padding: var(--s1) var(--s1) var(--s1) var(--s3);
  border-left: 3px solid var(--warn);
  background: var(--surface);
}
.home__old p {
  margin: 0;
  font-size: var(--text-md);
}
.arriving li {
  animation: match-in var(--t-slow) calc(var(--n) * 35ms) var(--ease-out) both;
}
@keyframes match-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .arriving li {
    animation: none;
  }
}
@media (max-width: 1000px) {
  .home {
    --match-columns: 112px minmax(130px, 1fr) minmax(0, 0.7fr) 40px repeat(5, minmax(30px, 38px));
  }
  .home__head {
    padding-right: 52px;
  }
}
@media (max-width: 760px) {
  .home {
    --match-columns: minmax(0, 1fr) 30px repeat(5, 28px);
    --gutter: 14px;
  }
  .home__head {
    display: none;
  }
}
</style>
