<script setup lang="ts">
import { ChevronLeft, ChevronRight, Link2, ArrowUpRight, Check, X } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { hitVar } from '~/utils/replay/hitColors'
import {
  categories,
  contactQuery,
  includesContact,
  isRight,
  kindNames,
  kinds,
  locateContact,
  pairsOf,
  resultText,
  score,
  titles,
  type Category,
  type Comparison,
  type ContactRow,
  type Kind,
  type Version,
} from '~/utils/replay/contactComparison'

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
const present = computed(() => data.value?.versions.map(version => version.key) ?? [])
const pairs = computed(() => pairsOf(present.value))
const chosenPair = ref('0')
const pair = computed(() => pairs.value[Number(chosenPair.value)] ?? pairs.value[0]!)
const pairOptions = computed(() =>
  pairs.value.map(([before, after], index) => ({
    value: String(index),
    label: `${titles[before]} → ${titles[after]}`,
  })),
)
const updated = computed(() =>
  data.value
    ? new Intl.DateTimeFormat('zh-TW', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(data.value.updatedAt))
    : '',
)

const kind = ref<Kind | 'all'>('all')
const filter = ref<Category>('all')
const game = ref('0')
const kindOptions = [
  { value: 'all', label: '全部動作' },
  ...kinds.map(value => ({ value, label: kindNames[value] })),
]
const gameOptions = computed(() => [
  { value: '0', label: '全場' },
  ...[...new Set(rows.value.map(row => row.set))].map(set => ({
    value: String(set),
    label: `第 ${set} 局`,
  })),
])
const inGame = computed(() =>
  rows.value.filter(row => game.value === '0' || String(row.set) === game.value),
)
const metrics = computed(() =>
  (['all', ...kinds] as const).map(key => {
    const contacts = key === 'all' ? inGame.value : inGame.value.filter(row => row.kind === key)
    return { key, scores: present.value.map(version => score(contacts, version)) }
  }),
)
const notes = computed(() =>
  (data.value?.versions ?? []).flatMap(({ key, waiting, extra }) => {
    const parts = [
      ...(waiting ? [`還有 ${waiting} 球分析中`] : []),
      ...(extra ? [`另外多抓 ${extra} 下`] : []),
    ]
    return parts.length ? [`${titles[key]}：${parts.join('，')}`] : []
  }),
)
const subset = computed(() =>
  inGame.value.filter(row => kind.value === 'all' || row.kind === kind.value),
)
const filtered = computed(() =>
  subset.value.filter(row => includesContact(row, filter.value, pair.value)),
)
const filterOptions = computed(() =>
  Object.entries(categories).map(([value, label]) => ({
    value,
    label: `${label} · ${subset.value.filter(row => includesContact(row, value as Category, pair.value)).length}`,
  })),
)

const linked = computed(() => locateContact(rows.value, route.query.rally, route.query.seq))
const invalid = computed(() => rows.value.length && route.query.rally && !linked.value)
const active = computed(() => filtered.value.find(row => row === linked.value) ?? filtered.value[0])
const index = computed(() => (active.value ? filtered.value.indexOf(active.value) : -1))
const answers = computed(() => {
  const row = active.value
  if (!row) return []
  return (data.value?.versions ?? []).map(({ key, match }) => {
    const result = row.results[key]
    return {
      key,
      text: resultText(result),
      right: isRight(row, key),
      kmh: result?.kmh ?? null,
      href: result?.rally ? `/matches/${match}/live?rally=${result.rally}` : null,
    }
  })
})
const wrong = (row: ContactRow, version: Version) => isRight(row, version) === false

const review = useTemplateRef<HTMLElement>('review')
const rail = useTemplateRef<HTMLElement>('rail')
function choose(row?: ContactRow) {
  if (row) void router.replace({ query: contactQuery(row) })
}
function pick(row: ContactRow) {
  choose(row)
  if (window.matchMedia('(max-width:760px)').matches) review.value?.scrollTo({ top: 0 })
}
function reset() {
  kind.value = 'all'
  filter.value = 'all'
  game.value = '0'
}
watch(
  filtered,
  list => {
    if (list.length && !list.includes(linked.value!) && !invalid.value)
      choose(
        !route.query.rally
          ? (list.find(row => includesContact(row, 'gained', pair.value)) ?? list[0])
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
      :line="error.statusCode === 403 ? '需要這幾個場次的檢視權限。' : '請確認網路連線。'"
      kind="error"
      :error="error"
      @retry="refresh()"
    />
    <UiState v-else-if="!data" title="載入擊球紀錄中…" />
    <UiState v-else-if="invalid" title="找不到這次擊球"
      ><UiButton @click="choose(rows[0])">回到對照表</UiButton></UiState
    >
    <template v-else>
      <header>
        <h1 tabindex="-1">擊球對照</h1>
        <b>{{ data.title }}</b>
        <span>{{ updated }} 更新</span>
        <div v-if="pairs.length > 1" class="pair">
          <UiSelect v-model="chosenPair" aria-label="比較哪兩版" :options="pairOptions" />
        </div>
      </header>
      <div class="desk">
        <section v-if="active" class="detail">
          <div class="current">
            <UiIconButton
              label="上一下"
              :disabled="index === 0"
              @click="choose(filtered[index - 1])"
              ><ChevronLeft
            /></UiIconButton>
            <strong>第 {{ active.set }} 局　第 {{ active.ordinal }} 球</strong>
            <UiIconButton
              label="下一下"
              :disabled="index + 1 === filtered.length"
              @click="choose(filtered[index + 1])"
              ><ChevronRight
            /></UiIconButton>
            <span>{{ index + 1 }} / {{ filtered.length }}</span>
            <UiButton class="share" variant="ghost" @click="copyLink"><Link2 />複製連結</UiButton>
          </div>
          <ReplayContactFilm :row="active" :pair="pair" />
          <div class="result" :style="{ '--columns': answers.length + 1 }">
            <div>
              <span>正確答案</span>
              <strong :style="{ color: hitVar(active.kind) }">{{ kindNames[active.kind] }}</strong>
              <span v-if="active.team"
                >{{ active.team }}{{ active.jersey ? ` ${active.jersey} 號` : '' }}</span
              >
              <span v-else-if="active.kind === 'other'">舉球、接球或攔網</span>
            </div>
            <div v-for="answer in answers" :key="answer.key">
              <a
                v-if="answer.href"
                :href="answer.href"
                target="_blank"
                rel="noopener"
                :aria-label="`${titles[answer.key]}，開啟這一球的回放`"
                >{{ titles[answer.key] }}<ArrowUpRight
              /></a>
              <span v-else>{{ titles[answer.key] }}</span>
              <strong
                >{{ answer.text }}<Check v-if="answer.right" aria-label="對" /><X
                  v-else-if="answer.right === false"
                  class="miss"
                  aria-label="錯"
              /></strong>
              <span v-if="answer.kmh">{{ answer.kmh }} km/h</span>
            </div>
          </div>
        </section>
        <UiState v-else title="沒有符合條件的擊球"
          ><UiButton @click="reset">清除篩選</UiButton></UiState
        >
        <aside>
          <div class="summary" :style="{ '--versions': present.length }">
            <div class="total heading">
              <span>判對</span><span v-for="v in present" :key="v">{{ titles[v] }}</span>
            </div>
            <button
              v-for="m in metrics"
              :key="m.key"
              type="button"
              class="total metric"
              :aria-pressed="kind === m.key"
              @click="kind = kind === m.key ? 'all' : m.key"
            >
              <b :style="{ borderColor: m.key === 'all' ? 'var(--text-2)' : hitVar(m.key) }">{{
                m.key === 'all' ? '全部' : kindNames[m.key]
              }}</b>
              <span v-for="(s, i) in m.scores" :key="i"
                >{{ s.rate }}<small>{{ s.hits }} / {{ s.total }}</small></span
              >
            </button>
            <p v-for="note in notes" :key="note">{{ note }}</p>
          </div>
          <div class="filters">
            <UiSelect v-model="game" aria-label="局數" :options="gameOptions" />
            <UiSelect v-model="kind" aria-label="動作" :options="kindOptions" />
            <UiSelect v-model="filter" aria-label="結果" :options="filterOptions" />
          </div>
          <div class="gridrow heading">
            <span>局 · 球</span><span>正確答案</span
            ><span v-for="v in pair" :key="v">{{ titles[v] }}</span>
          </div>
          <div ref="rail" class="rail">
            <button
              v-for="r in filtered"
              :key="`${r.set}-${r.ordinal}-${r.seq}`"
              type="button"
              class="gridrow entry"
              :aria-current="r === active"
              @click="pick(r)"
            >
              <span
                >{{ r.set }} · {{ r.ordinal
                }}<small>{{ (r.timeUs / 1e6).toFixed(2) }} 秒</small></span
              >
              <b :style="{ color: hitVar(r.kind) }">{{ kindNames[r.kind] }}</b>
              <span
                v-for="v in pair"
                :key="v"
                :class="{ wrong: wrong(r, v), waiting: isRight(r, v) === null }"
                >{{ resultText(r.results[v]) }}</span
              >
            </button>
          </div>
        </aside>
      </div>
    </template>
  </section>
</template>
<style scoped>
.review {
  --control: 36px;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color-scheme: dark;
}
header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px var(--s3);
  min-height: 50px;
  padding: 6px 20px;
  border-block: 1px solid var(--line);
}
h1 {
  font-size: var(--text-base);
  font-weight: 700;
}
header b {
  font-weight: 500;
}
.pair {
  width: 216px;
  margin-left: auto;
}
header span,
.current span,
.heading,
.result span,
.result a,
small,
.summary p,
.waiting {
  color: var(--text-2);
}
svg {
  width: 16px;
  height: 16px;
}
.desk {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(332px, 29vw, 440px);
  min-height: 0;
}
.detail {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-height: 0;
  min-width: 0;
}
.current {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: 4px 14px;
  border-bottom: 1px solid var(--line);
}
.current strong {
  font-size: var(--text-md);
}
.current .share {
  margin-left: auto;
}
.result {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  border-top: 1px solid var(--line);
  padding: 10px 0;
}
.result > div {
  display: grid;
  align-content: start;
  justify-items: start;
  gap: 2px;
  min-height: 66px;
  padding: 0 clamp(8px, 1.4vw, 28px);
}
.result > div + div {
  border-left: 1px solid var(--line);
}
.result a,
.result strong {
  display: flex;
  align-items: center;
  gap: 5px;
}
.result strong {
  font-size: var(--text-lg);
}
.result a:hover {
  color: var(--text);
  text-decoration: underline;
}
.miss {
  color: var(--bad);
}
aside {
  display: grid;
  grid-template-rows: auto auto auto minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--line);
}
.summary {
  padding: 4px 0 6px;
  background: var(--surface);
}
.summary p {
  padding: 4px 16px 0;
  font-size: var(--text-xs);
}
.total,
.gridrow {
  display: grid;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 0 16px;
  text-align: right;
}
.total {
  grid-template-columns: 62px repeat(var(--versions), minmax(0, 1fr));
}
.gridrow {
  grid-template-columns: 1fr 0.9fr 1fr 1fr;
}
.total > :first-child,
.gridrow > :first-child {
  text-align: left;
}
.heading {
  min-height: 28px;
  font-size: var(--text-xs);
}
.metric {
  min-height: 39px;
}
.metric b {
  padding-left: 8px;
  border-left: 3px solid;
}
.metric span {
  font-weight: 600;
}
small {
  display: block;
  font-size: var(--text-xs);
  font-weight: 400;
}
.metric:hover,
.entry:hover,
.entry[aria-current='true'] {
  background: var(--surface-2);
}
.metric[aria-pressed='true'] {
  background: var(--chosen);
}
.filters {
  display: grid;
  grid-template-columns: 0.8fr 0.95fr 1.25fr;
  gap: 6px;
  padding: 8px 12px 4px;
}
.rail {
  overflow: auto;
  min-height: 0;
  scrollbar-width: thin;
}
.entry {
  min-height: 50px;
  border-top: 1px solid var(--line);
}
.entry[aria-current='true'] {
  box-shadow: inset 3px 0 var(--text);
}
.wrong {
  text-decoration: underline;
  text-decoration-color: var(--bad);
  text-underline-offset: 5px;
}
@media (max-width: 760px) {
  .review {
    --control: var(--tap);
    display: block;
    overflow: auto;
  }
  header {
    padding: 6px 12px;
  }
  .pair {
    width: 100%;
  }
  .desk {
    display: block;
  }
  .current {
    padding: 2px 6px;
    gap: 4px;
  }
  .current .share {
    padding-inline: 8px;
  }
  .result {
    font-size: var(--text-xs);
  }
  .result > div {
    padding-inline: 8px;
  }
  .result a svg {
    display: none;
  }
  .result strong {
    font-size: var(--text-base);
  }
  aside {
    height: 88dvh;
    border: 0;
  }
}
</style>
