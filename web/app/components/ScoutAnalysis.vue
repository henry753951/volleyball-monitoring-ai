<script setup lang="ts">
import { ChevronRight, ListFilter, RotateCcw } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { filterScouting, type ScoutFilter, type ScoutNote, type ScoutRow } from '~/utils/scouting'
import {
  clockText,
  confirmedPass,
  organizationName,
  scoutLabels,
  scoutLineup,
  scoutRoster,
} from '~/utils/scoutDisplay'

const props = defineProps<{ match: CoachMatchState['match']; analytics: CoachMatchAnalytics }>()
const query = useRoute().query
const { rows, loading, error, refresh, busy, save, entries, notes, canEdit, message } = useScouting(
  () => props.match,
  () => props.analytics,
)
const roster = computed(() => scoutRoster(props.analytics))
const player = (id: string | null) => roster.value.player(id)
const team = ref(
  props.match.teams.find(t => t.id === query.team)?.id ?? props.match.teams[0]?.id ?? '',
)
const set = ref(typeof query.set === 'string' ? query.set : '')
const choices = computed(() => [
  ...props.match.teams.map(t => ({
    value: t.id,
    label: t.name,
    count: rows.value.filter(r => r.teamId === t.id).length,
  })),
  ...(rows.value.some(r => !r.teamId)
    ? [{ value: 'unknown', label: '待分隊', count: rows.value.filter(r => !r.teamId).length }]
    : []),
])
const teamRows = computed(() =>
  rows.value.filter(r => (team.value === 'unknown' ? !r.teamId : r.teamId === team.value)),
)
watch(choices, opts => {
  if (!opts.some(o => o.value === team.value)) team.value = opts[0]?.value ?? ''
})
const filters = ref<ScoutFilter>({})
const verified = ref(false)
const advanced = ref(false)
const more = [
  'occurrence',
  'lineup',
  'receiverId',
  'receiveType',
  'targetId',
  'attackerId',
  'attackPosition',
  'attackType',
  'landing',
  'result',
  'ruleVersion',
] as const
const quick = ['rotation', 'quality', 'organization', 'setterId'] as const
type Field = (typeof more)[number] | (typeof quick)[number]
const allFields = [...quick, ...more]
for (const k of ['receiverId', 'setterId', 'targetId', 'attackerId'] as const) {
  const id = query[k]
  if (typeof id === 'string' && roster.value.players.get(id)?.team_id === team.value) {
    filters.value[k] = id
    if (k !== 'setterId') advanced.value = true
  }
}
function options(k: Field) {
  const opts = new Map<string, string>()
  for (const row of teamRows.value) {
    const v = row[k]
    if (k === 'lineup')
      opts.set(JSON.stringify(v), row.lineup.some(Boolean) ? scoutLineup(row, player) : '未知')
    else if (typeof v === 'string')
      opts.set(
        JSON.stringify(v),
        k.endsWith('Id')
          ? roster.value.player(v, true)
          : k === 'organization'
            ? organizationName(v)
            : v,
      )
    else opts.set('null', '未知')
  }
  return [...opts.entries()].sort((a, b) => a[1].localeCompare(b[1], 'zh', { numeric: true }))
}
const possible = computed(() => new Map(allFields.map(k => [k, options(k)])))
function apply(k: Field, e: Event) {
  const v = (e.target as HTMLSelectElement).value
  if (!v) delete filters.value[k]
  else Object.assign(filters.value, { [k]: JSON.parse(v) })
}
const active = computed(
  () => Object.keys(filters.value).length + (set.value ? 1 : 0) + (verified.value ? 1 : 0),
)
function reset() {
  filters.value = {}
  set.value = ''
  verified.value = false
}
watch(team, reset)
const matches = computed(() =>
  filterScouting(teamRows.value, {
    ...filters.value,
    ...(set.value ? { setNumber: Number(set.value) } : {}),
  }).filter(r => !verified.value || confirmedPass(r)),
)
const subset = shallowRef<{ title: string; ids: Set<string> } | null>(null)
const list = useTemplateRef<HTMLElement>('list')
const editor = ref<string | null>(null)
const shown = computed(() =>
  matches.value.filter(row => !subset.value || subset.value.ids.has(row.rallyId)),
)
const current = computed(() => rows.value.find(r => r.rallyId === editor.value))
const nextRow = computed(
  () => shown.value[shown.value.findIndex(r => r.rallyId === editor.value) + 1],
)
const notice = ref('')
function inspect(title: string, items: ScoutRow[]) {
  subset.value = { title, ids: new Set(items.map(r => r.rallyId)) }
  void nextTick(() => list.value?.scrollIntoView({ block: 'start' }))
}
watch(
  [team, set, filters, verified],
  () => {
    subset.value = null
    notice.value = ''
  },
  { deep: true },
)
function open(row?: ScoutRow) {
  message.value = ''
  editor.value = row?.rallyId ?? null
}
async function store(teamId: string, note: ScoutNote, version: number, next: boolean) {
  const r = current.value
  if (!r) return
  const following = next ? nextRow.value : undefined
  if (await save(r.rallyId, teamId, note, version)) {
    notice.value =
      '第 ' +
      r.setNumber +
      ' 局第 ' +
      r.ordinal +
      ' 球' +
      (Object.keys(note).length ? '已儲存' : '已清除人工紀錄')
    open(following)
  }
}
const setOptions = computed(() =>
  [...new Set(rows.value.map(r => r.setNumber))].sort((a, b) => a - b),
)
</script>
<template>
  <section class="scout" aria-label="接發分配">
    <div class="bar">
      <UiTabs v-model="team" :options="choices" as="filter" aria-label="接發隊" />
      <button type="button" class="toggle" :disabled="loading || busy" @click="refresh()">
        <RotateCcw :size="15" /> 更新
      </button>
    </div>
    <UiState
      v-if="error"
      kind="error"
      title="情蒐紀錄讀取失敗"
      line="請重新整理後再試。"
      @retry="refresh()"
    />
    <UiSkeleton v-else-if="loading" :count="4" row="62px" />
    <template v-else>
      <div class="filters">
        <label
          >局次<select v-model="set">
            <option value="">全場</option>
            <option v-for="n in setOptions" :key="n" :value="String(n)">第 {{ n }} 局</option>
          </select></label
        >
        <label v-for="k in advanced ? [...quick, ...more] : quick" :key="k"
          >{{ scoutLabels[k] }}
          <select
            :aria-label="scoutLabels[k]"
            :value="filters[k] === undefined ? '' : JSON.stringify(filters[k])"
            @change="apply(k, $event)"
          >
            <option value="">全部</option>
            <option v-for="[id, label] in possible.get(k)" :key="id" :value="id">
              {{ label }}
            </option>
          </select>
        </label>
        <button
          type="button"
          class="toggle"
          :aria-expanded="advanced"
          @click="advanced = !advanced"
        >
          <ListFilter :size="16" />{{ advanced ? '收起條件' : '更多條件' }}
        </button>
      </div>
      <div class="bar source">
        <span
          >{{ matches.length }} 球 ·
          {{ verified ? '已確認舉球者與對象' : '含系統推測，未知另列' }}</span
        >
        <label><input type="checkbox" v-model="verified" />只看人工確認傳球雙方</label>
        <button v-if="active" type="button" class="toggle" @click="reset">
          清除 {{ active }} 個條件
        </button>
      </div>
      <div v-if="!advanced && more.some(k => filters[k] !== undefined)" class="chips">
        <template v-for="k in more" :key="k"
          ><button
            v-if="filters[k] !== undefined"
            type="button"
            class="toggle"
            @click="delete filters[k]"
          >
            {{ scoutLabels[k] }} ·
            {{
              possible.get(k)?.find(item => item[0] === JSON.stringify(filters[k]))?.[1] ?? '未知'
            }}
            ×
          </button></template
        >
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
      <p v-if="team === 'unknown'">無法確認由哪一隊接發。請逐球指定接發隊，存好後會移到該隊。</p>
      <ScoutDistribution
        v-else-if="matches.length"
        :rows="matches"
        :player="player"
        @inspect="inspect"
      />
      <p v-else>目前條件沒有符合的回合。</p>
      <header ref="list" class="bar">
        <h3>{{ subset?.title ?? '逐球紀錄' }} · {{ shown.length }} 球</h3>
        <button v-if="subset" type="button" class="toggle" @click="subset = null">
          回到全部符合條件的球
        </button>
      </header>
      <p v-if="subset && !shown.length">這組回合已更新，請回到分配表重新選取。</p>
      <div v-if="shown.length" class="log">
        <div class="record headings">
          <span>回合 · 片內時間</span><span>輪次 · 接發</span><span>實際舉球 → 對象</span
          ><span>實際攻擊 · 結果</span><span>傳球資料</span>
        </div>
        <button v-for="r in shown" :key="r.rallyId" type="button" class="record" @click="open(r)">
          <span
            >第 {{ r.setNumber }} 局 第 {{ r.ordinal }} 球<small>{{
              clockText(r.seconds ?? r.setterSeconds ?? r.attackSeconds)
            }}</small></span
          >
          <span
            >{{ r.rotation || '輪次未知'
            }}<small>{{
              r.hasReception === false
                ? '未接發'
                : player(r.receiverId) + ' · ' + (r.quality || '品質未知')
            }}</small></span
          >
          <span
            >{{
              r.hasSet === false
                ? '未形成舉球'
                : r.hasSet === null
                  ? '舉球未判定'
                  : player(r.setterId) + ' → ' + player(r.targetId)
            }}<small>{{ r.hasSet ? organizationName(r.organization) : '—' }}</small></span
          >
          <span
            >{{
              r.hasAttack === false
                ? '未形成攻擊'
                : r.hasAttack
                  ? player(r.attackerId)
                  : '攻擊未判定'
            }}<small>{{ r.result || '—' }}</small></span
          >
          <span>{{
            confirmedPass(r)
              ? '人工確認'
              : r.sources.targetId === 'machine' || r.sources.setterId === 'machine'
                ? '含推測'
                : r.source === 'manual'
                  ? '已補記'
                  : '待確認'
          }}</span
          ><ChevronRight :size="16" />
        </button>
      </div>
    </template>
    <ScoutRecord
      v-if="current"
      :key="current.rallyId"
      :match="match"
      :analytics="analytics"
      :row="current"
      :stored="notes[current.rallyId] ?? {}"
      :version="entries.get(current.rallyId)?.version ?? 0"
      :editable="canEdit"
      :busy="busy"
      :error="message"
      :can-next="!!nextRow"
      @close="open()"
      @save="store"
    />
  </section>
</template>
<style scoped>
.scout {
  font-size: var(--text-sm);
  padding-top: 12px;
}
.bar,
.chips,
.source label,
.toggle {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
}
.bar {
  justify-content: space-between;
}
.toggle,
select {
  font: inherit;
  min-height: 40px;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line-2);
  border-radius: 8px;
  padding: 6px 10px;
  cursor: pointer;
  max-width: 100%;
  min-width: 0;
}
.toggle {
  justify-content: center;
  gap: 6px;
}
.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(134px, 100%), 1fr));
  gap: 10px;
  align-items: end;
  padding: 16px 0 6px;
}
.filters label {
  display: grid;
  gap: 6px;
  color: var(--text-2);
  min-width: 0;
}
.source {
  min-height: 46px;
  color: var(--text-2);
  margin: 4px 0 12px;
}
.source label {
  gap: 5px;
  cursor: pointer;
  min-height: 36px;
}
header.bar {
  margin-top: 20px;
  scroll-margin: 12px;
}
h3 {
  font-size: var(--text-md);
  font-weight: 650;
}
.log {
  border-top: 1px solid var(--line);
}
.record {
  display: grid;
  align-items: center;
  grid-template-columns: 1fr 1.15fr 1.3fr 1.2fr 0.72fr 18px;
  gap: 10px;
  padding: 12px 8px;
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--line);
  color: var(--text);
  background: none;
  text-align: left;
  font: inherit;
  line-height: 1.5;
}
.record span {
  overflow-wrap: anywhere;
}
button.record {
  cursor: pointer;
}
.record small {
  display: block;
  font-size: var(--text-xs);
  color: var(--text-2);
}
.headings {
  font-size: var(--text-xs);
  color: var(--text-2);
}
button.record:hover,
.toggle:hover {
  background: var(--surface-2);
}
@media (max-width: 720px) {
  .record {
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .headings {
    display: none;
  }
  .record span:nth-child(5) {
    font-size: var(--text-xs);
    color: var(--text-2);
  }
  .record svg {
    justify-self: end;
  }
}
</style>
