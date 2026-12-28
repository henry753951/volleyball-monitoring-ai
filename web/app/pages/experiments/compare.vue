<script setup lang="ts">
import { ChevronLeft, ChevronRight, Link2, ArrowUpRight, Check, X, Download } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { hitVar } from '~/utils/hitColors'
import {
  actionText,
  versions,
  pairs,
  titles,
  score,
  contactQuery,
  locateContact,
  categories,
  includesContact,
  kinds,
  type ContactRow,
  type Category,
  type Comparison,
  type Kind,
} from '~/utils/contactComparison'

definePageMeta({ layout: 'coach' })
useHead({ title: '擊球對照 · VollyAI' })
const route = useRoute()
const router = useRouter()
const { data, error, refresh } = await useFetch<Comparison>('/experiments/files/review.json', {
  server: false,
  deep: false,
  retry: 0,
})
const rows = computed(() => data.value?.rows ?? [])
const revised = computed(() => rows.value.length > 0 && rows.value.every(r => !!r.revised))
const selected = ref<keyof typeof pairs>('revision')
const pair = computed(() => (revised.value ? pairs[selected.value] : pairs.history))
const available = computed(() => (revised.value ? versions : pairs.history))
const kind = ref<Kind | 'all'>('all')
const filter = ref<Category>('all')
const game = ref(0)
const games = computed(() => [...new Set(rows.value.map(r => r.set))])
const inGame = computed(() => rows.value.filter(r => !game.value || r.set === game.value))
const metrics = computed(() =>
  (['all', ...kinds] as const).map(key => {
    const contacts = key === 'all' ? inGame.value : inGame.value.filter(r => r.kind === key)
    return { key, total: contacts.length, scores: available.value.map(v => score(contacts, v)) }
  }),
)
const subset = computed(() =>
  rows.value.filter(
    r => (!game.value || r.set === game.value) && (kind.value === 'all' || r.kind === kind.value),
  ),
)
const filtered = computed(() =>
  subset.value.filter(r => includesContact(r, filter.value, pair.value)),
)
const counts = computed(() =>
  Object.keys(categories)
    .filter(key => key !== 'weight' || pair.value[1] === 'revised')
    .map(key => ({
      key,
      label: categories[key as Category],
      n: subset.value.filter(r => includesContact(r, key as Category, pair.value)).length,
    })),
)
const linked = computed(() => locateContact(rows.value, route.query.rally, route.query.seq))
const invalid = computed(() => rows.value.length && route.query.rally && !linked.value)
const active = computed(() => filtered.value.find(r => r === linked.value) ?? filtered.value[0])
const index = computed(() => (active.value ? filtered.value.indexOf(active.value) : -1))
const review = useTemplateRef<HTMLElement>('review')
function pick(row: ContactRow) {
  choose(row)
  if (window.matchMedia('(max-width:760px)').matches) review.value?.scrollTo({ top: 0 })
}
const rail = useTemplateRef<HTMLElement>('rail')
function choose(row?: ContactRow) {
  if (row) void router.replace({ query: contactQuery(row) })
}
function reset() {
  kind.value = 'all'
  filter.value = 'all'
  game.value = 0
}
watch(
  filtered,
  list => {
    if (list.length && !list.includes(linked.value!) && !invalid.value)
      choose(
        !route.query.rally
          ? (list.find(r => includesContact(r, 'gained', pair.value)) ?? list[0])
          : list[0],
      )
  },
  { immediate: true },
)
watch(
  [index, filtered, rail],
  () => {
    const box = rail.value
    const el = box?.querySelector<HTMLElement>('[aria-current=true]')
    if (!box || !el) return
    const item = el.getBoundingClientRect(),
      area = box.getBoundingClientRect()
    if (item.top < area.top || item.bottom > area.bottom)
      box.scrollTop += item.top - area.top - (area.height - item.height) / 2
  },
  { flush: 'post', immediate: true },
)
async function copyLink() {
  if (!active.value) return
  const url = new URL(
    router.resolve({ path: route.path, query: contactQuery(active.value) }).href,
    location.origin,
  )
  try {
    await navigator.clipboard.writeText(url.href)
    toast.success('已複製這次擊球的連結')
  } catch {
    window.prompt('複製連結', url.href)
  }
}
</script>
<template>
  <section ref="review" class="review">
    <UiState
      v-if="error"
      title="無法開啟對照表"
      :line="
        error.statusCode === 403 ? '需要原版和新版兩個場次的檢視權限。' : '請確認場次與網路連線。'
      "
      kind="error"
      @retry="refresh()"
    />
    <UiState v-else-if="!data" title="載入擊球紀錄中…" />
    <UiState v-else-if="invalid" title="找不到這次擊球"
      ><UiButton @click="choose(rows[0])">回到對照表</UiButton></UiState
    >
    <template v-else>
      <header>
        <div class="title">
          <h1 tabindex="-1">擊球對照</h1>
          <span>實驗</span><b>{{ data.title }}</b>
        </div>
        <nav>
          <a v-if="data.pdf" href="/experiments/files/report.pdf" download><Download />報告</a
          ><a v-if="data.excel" href="/experiments/files/report.xlsx" download><Download />Excel</a>
        </nav>
      </header>
      <div class="desk">
        <section v-if="active" class="detail">
          <div class="current">
            <button
              aria-label="上一筆"
              :disabled="index === 0"
              @click="choose(filtered[index - 1])"
            >
              <ChevronLeft />
            </button>
            <strong>第 {{ active.set }} 局　第 {{ active.ordinal }} 球</strong>
            <button
              aria-label="下一筆"
              :disabled="index + 1 === filtered.length"
              @click="choose(filtered[index + 1])"
            >
              <ChevronRight />
            </button>
            <span>{{ index + 1 }} / {{ filtered.length }}</span>
            <button class="share" @click="copyLink"><Link2 />複製連結</button>
          </div>
          <ContactFilm :row="active" :pair="pair" />
          <div class="result" :class="{ revised }">
            <div class="truth">
              <span>人工標記</span
              ><strong :style="{ color: hitVar(active.kind) }">{{
                actionText(active.kind)
              }}</strong>
              <span v-if="active.team"
                >{{ active.team }} {{ active.jersey ? active.jersey + ' 號' : '' }}</span
              >
            </div>
            <div v-for="k in available" :key="k">
              <span v-if="k === 'revised'" :title="data.revision">修正後 · 重算</span>
              <a
                v-else
                :href="
                  '/matches/' +
                  (k === 'original' ? data.originalId : data.updatedId) +
                  '/live?rally=' +
                  active[k].rally
                "
                target="_blank"
                rel="noopener"
                :aria-label="titles[k] + '回放'"
                >{{ titles[k] }}回放<ArrowUpRight
              /></a>
              <strong
                >{{ actionText(active[k]?.final)
                }}<Check v-if="active[k]?.final === active.kind" aria-label="相符" /><X
                  v-else
                  class="miss"
                  aria-label="不符"
              /></strong>
              <span v-if="k === 'revised' && filter === 'weight'"
                >不加權 {{ actionText(active.unweighted?.final) }}</span
              >
              <span v-else-if="active[k]?.initial">投票 {{ actionText(active[k]?.initial) }}</span>
              <span v-else>{{ active[k]?.track == null ? '未配到人' : '無動作票' }}</span>
            </div>
          </div>
        </section>
        <UiState v-else title="沒有符合條件的擊球"
          ><UiButton @click="reset">清除篩選</UiButton></UiState
        >
        <aside>
          <div class="summary">
            <h2>
              人工觸球時間 · 動作判對率 <span>{{ inGame.length }} 次</span>
            </h2>
            <div class="gridrow heading" :class="{ revised }">
              <span>動作</span><span>次數</span
              ><span v-for="v in available" :key="v">{{ titles[v] }}</span>
            </div>
            <button
              v-for="m in metrics"
              :key="m.key"
              class="gridrow metric"
              :class="{ revised }"
              :aria-pressed="kind === m.key"
              @click="kind = kind === m.key ? 'all' : m.key"
            >
              <b :style="{ borderColor: m.key === 'all' ? 'var(--text-2)' : hitVar(m.key) }">{{
                m.key === 'all' ? '全部' : actionText(m.key)
              }}</b>
              <span>{{ m.total }}</span>
              <span v-for="(s, i) in m.scores" :key="i" :title="s.hits + ' / ' + s.total">{{
                s.rate
              }}</span>
            </button>
            <select
              v-if="revised"
              v-model="selected"
              aria-label="比較版本"
              class="pair"
              @change="filter = 'all'"
            >
              <option v-for="(p, key) in pairs" :value="key" :key="key">
                {{ titles[p[0]] }} → {{ titles[p[1]] }}
              </option>
            </select>
          </div>
          <div class="filters">
            <select v-model="game" aria-label="局數">
              <option :value="0">全場</option>
              <option v-for="g in games" :key="g" :value="g">第 {{ g }} 局</option>
            </select>
            <select v-model="filter" aria-label="判定結果">
              <option v-for="c in counts" :key="c.key" :value="c.key">
                {{ c.label }} · {{ c.n }}
              </option>
            </select>
            <button @click="reset">清除</button>
          </div>
          <div class="gridrow heading">
            <span>局 · 球</span><span>人工</span
            ><span v-for="v in pair" :key="v">{{ titles[v] }}</span>
          </div>
          <div ref="rail" class="rail">
            <button
              v-for="r in filtered"
              :key="r.updated.rally + '-' + r.seq"
              class="gridrow entry"
              :aria-current="r === active"
              @click="pick(r)"
            >
              <span
                >{{ r.set }} · {{ r.ordinal
                }}<small>{{ (r.timeUs / 1e6).toFixed(2) }} 秒</small></span
              >
              <b :style="{ color: hitVar(r.kind) }">{{ actionText(r.kind) }}</b>
              <span v-for="k in pair" :key="k" :class="{ wrong: r[k]?.final !== r.kind }">{{
                actionText(r[k]?.final)
              }}</span>
            </button>
          </div>
        </aside>
      </div>
    </template>
  </section>
</template>
<style scoped>
.review {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color-scheme: dark;
}
.review :deep(select) {
  appearance: none;
  -webkit-appearance: none;
  color: var(--text);
  padding-right: 24px;
  background-image:
    linear-gradient(45deg, transparent 49%, var(--text-2) 51%),
    linear-gradient(135deg, var(--text-2) 49%, transparent 51%);
  background-size: 5px 5px;
  background-position:
    right 12px center,
    right 7px center;
  background-repeat: no-repeat;
}
header,
.title,
nav,
nav a,
.current,
.current button,
.result a,
.result strong,
.filters {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  min-height: 50px;
  justify-content: space-between;
  padding: 6px 20px;
  border-block: 1px solid var(--line);
  flex-wrap: wrap;
}
h1 {
  font-size: var(--text-base);
  font-weight: 700;
}
.title span {
  font-size: 12px;
  background: var(--surface-2);
  color: var(--text-2);
  padding: 2px 5px;
  border-radius: 4px;
}
.title b {
  margin-left: 10px;
  font-weight: 500;
}
nav a,
.current button,
.filters button {
  min-height: 34px;
  border-radius: 5px;
  padding: 0 9px;
}
nav a:hover,
button:hover:not(:disabled),
button[aria-pressed='true'],
.entry[aria-current='true'] {
  background: var(--surface-2);
}
svg {
  width: 16px;
  height: 16px;
}
.desk {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(318px, 29vw, 440px);
  min-height: 0;
}
.detail {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-height: 0;
  min-width: 0;
}
.current {
  padding: 5px 14px;
  border-bottom: 1px solid var(--line);
}
.current strong {
  font-size: var(--text-md);
}
.current span,
button:disabled,
.heading,
.result span,
small,
h2 span {
  color: var(--text-2);
}
.current .share {
  margin-left: auto;
}
.result {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-top: 1px solid var(--line);
  padding: 12px 0;
}
.result > div {
  padding: 0 clamp(12px, 2vw, 32px);
  display: grid;
  justify-items: start;
  gap: 3px;
}
.result > div + div {
  border-left: 1px solid var(--line);
}
.result.revised {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.result.revised > div {
  padding-inline: clamp(6px, 1.1vw, 20px);
}
.gridrow.revised {
  grid-template-columns: 1fr 0.65fr repeat(3, 1fr);
  padding-inline: 10px;
  font-size: 13px;
}
.pair {
  width: calc(100% - 24px);
  margin: 8px 12px 0;
  padding: 6px 10px;
  border-radius: 5px;
  background-color: var(--surface-2);
}
.result strong {
  font-size: var(--text-lg);
}
.miss {
  color: var(--bad);
}
.result a:hover,
nav a:hover {
  text-decoration: underline;
}
aside {
  display: grid;
  grid-template-rows: auto auto auto minmax(0, 1fr);
  min-height: 0;
  border-left: 1px solid var(--line);
}
.summary {
  padding: 12px 0 8px;
  background: var(--surface);
}
h2 {
  font-weight: 600;
  padding: 0 16px 6px;
}
h2 span {
  float: right;
  font-weight: 400;
}
.gridrow {
  display: grid;
  grid-template-columns: 1fr 0.9fr 1fr 1fr;
  align-items: center;
  text-align: right;
  width: 100%;
  padding: 0 16px;
  gap: 3px;
}
.gridrow > :first-child {
  text-align: left;
}
.heading {
  font-size: 12px;
  min-height: 28px;
}
.metric {
  min-height: 34px;
}
.metric b {
  border-left: 3px solid;
  padding-left: 8px;
}
.metric[aria-pressed='true'] {
  background: var(--chosen);
}
.filters {
  padding: 10px 12px 6px;
}
.filters select {
  min-height: 34px;
  border-radius: 5px;
  padding-left: 8px;
  background-color: var(--surface-2);
  color: var(--text);
  min-width: 0;
}
.filters select:nth-child(2) {
  flex: 1;
}
.rail {
  overflow: auto;
  min-height: 0;
  scrollbar-width: thin;
}
.entry {
  min-height: 57px;
  border-top: 1px solid var(--line);
}
.entry[aria-current='true'] {
  box-shadow: inset 3px 0 var(--text);
}
.entry small {
  display: block;
  font-size: 12px;
}
.wrong {
  text-decoration: underline;
  text-decoration-color: var(--bad);
  text-underline-offset: 5px;
}
@media (min-width: 761px) and (max-height: 670px) {
  header {
    min-height: 38px;
    padding-block: 1px;
  }
  .result {
    padding: 5px 0;
  }
  .result > div {
    gap: 0;
  }
  .summary {
    padding: 3px 0;
  }
  .metric {
    min-height: 28px;
  }
  .current {
    padding: 0 8px;
  }
}
@media (max-width: 760px) {
  .review {
    display: block;
    overflow: auto;
  }
  header {
    padding: 4px 10px;
  }
  .title b {
    margin: 0;
    font-size: 12px;
  }
  nav {
    gap: 0;
  }
  nav a {
    padding: 0 5px;
    gap: 4px;
  }
  .desk {
    display: block;
  }
  .current {
    padding: 3px 6px;
    gap: 3px;
  }
  .current button {
    padding: 0 5px;
  }
  .result {
    padding: 8px 0;
    font-size: 12px;
  }
  .result strong {
    font-size: 16px;
  }
  .result > div {
    padding: 0 10px;
  }
  aside {
    height: 75dvh;
    border: 0;
  }
}
</style>
