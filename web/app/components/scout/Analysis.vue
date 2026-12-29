<script setup lang="ts">
import { usePhone } from '~/composables/app/usePhone'
import { ChevronRight, ListFilter, RotateCcw } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  filterScouting,
  type ScoutFilter,
  type ScoutNote,
  type ScoutRow,
} from '~/utils/scout/scouting'
import {
  clockText,
  confirmedPass,
  organizationName,
  scoutLabels,
  scoutLineup,
  scoutRoster,
} from '~/utils/scout/scoutDisplay'

const props = defineProps<{ match: CoachMatchState['match']; analytics: CoachMatchAnalytics }>()
const query = useRoute().query
const { rows, loading, error, refresh, busy, save, entries, notes, canEdit, message } = useScouting(
  () => props.match,
  () => props.analytics,
)
const roster = computed(() => scoutRoster(props.analytics))
const player = (id: string | null) => roster.value.player(id)
const nameOf = (id: string) => roster.value.players.get(id)?.name ?? ''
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
    ? [{ value: 'unknown', label: '還沒分隊', count: rows.value.filter(r => !r.teamId).length }]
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
  'receiveType',
  'targetId',
  'attackPosition',
  'attackType',
  'landing',
  'result',
  'ruleVersion',
] as const
const quick = [
  'receiverId',
  'setterId',
  'attackerId',
  'rotation',
  'quality',
  'organization',
] as const
type Field = (typeof more)[number] | (typeof quick)[number]
const allFields = [...quick, ...more]
for (const k of ['receiverId', 'setterId', 'targetId', 'attackerId'] as const) {
  const id = query[k]
  if (typeof id === 'string' && roster.value.players.get(id)?.team_id === team.value) {
    filters.value[k] = id
  }
}
const roleStages = {
  receiverId: 'hasReception',
  setterId: 'hasSet',
  targetId: 'hasSet',
  attackerId: 'hasAttack',
} as const
function options(k: Field) {
  const opts = new Map<string, string>()
  for (const row of teamRows.value) {
    if (k in roleStages && row[roleStages[k as keyof typeof roleStages]] !== true) continue
    const v = row[k]
    if (k === 'lineup')
      opts.set(JSON.stringify(v), row.lineup.some(Boolean) ? scoutLineup(row, player) : '沒有記錄')
    else if (typeof v === 'string')
      opts.set(
        JSON.stringify(v),
        k.endsWith('Id')
          ? roster.value.player(v, true)
          : k === 'organization'
            ? organizationName(v)
            : v,
      )
    else opts.set('null', '沒有記錄')
  }
  return [...opts.entries()].sort((a, b) => a[1].localeCompare(b[1], 'zh', { numeric: true }))
}
const possible = computed(() => new Map(allFields.map(k => [k, options(k)])))
function choose(k: 'receiverId' | 'setterId' | 'attackerId', id: string) {
  if (filters.value[k] === id) delete filters.value[k]
  else filters.value[k] = id
}
/** Only what can narrow the list; a field that nobody filled in has nothing to choose. */
const offered = computed(() =>
  allFields.filter(k => filters.value[k] !== undefined || (possible.value.get(k)?.length ?? 0) > 1),
)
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
    ...(filters.value.receiverId !== undefined ? { hasReception: true } : {}),
    ...(filters.value.setterId !== undefined || filters.value.targetId !== undefined
      ? { hasSet: true }
      : {}),
    ...(filters.value.attackerId !== undefined ? { hasAttack: true } : {}),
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
const place = computed(() => shown.value.findIndex(r => r.rallyId === editor.value))
const rowBy = (by: 1 | -1) => (place.value < 0 ? undefined : shown.value[place.value + by])
const notice = ref('')
function inspect(title: string, items: ScoutRow[]) {
  subset.value = { title, ids: new Set(items.map(r => r.rallyId)) }
  void nextTick(() => list.value?.scrollIntoView?.({ block: 'start' }))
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
async function store(teamId: string, note: ScoutNote, version: number, next: 1 | -1 | null) {
  const r = current.value
  if (!r) return
  const following = next ? rowBy(next) : undefined
  if (await save(r.rallyId, teamId, note, version)) {
    notice.value =
      '第 ' +
      r.setNumber +
      ' 局第 ' +
      r.ordinal +
      ' 球' +
      (Object.keys(note).length ? '存好了' : '的紀錄已清除')
    open(following)
  }
}
const setOptions = computed(() => [
  { value: '', label: '全場' },
  ...[...new Set(rows.value.map(r => r.setNumber))]
    .sort((a, b) => a - b)
    .map(n => ({ value: String(n), label: `第 ${n} 局` })),
])
/** How sure a line is, in one word. */
const certainty = (r: ScoutRow) =>
  confirmedPass(r)
    ? '人確認過'
    : r.sources.targetId === 'machine' || r.sources.setterId === 'machine'
      ? '自動判讀'
      : r.source === 'manual'
        ? '人補過'
        : '可以補上'
const phone = usePhone()
</script>
<template>
  <section
    class="scout"
    aria-label="接發進攻"
    :style="{ '--scout-kit': team === match.teams[0]?.id ? 'var(--home)' : 'var(--away)' }"
  >
    <div class="scope">
      <div>
        <h2>接發後的第一波進攻</h2>
        <UiIconButton label="重新整理" :disabled="loading || busy" @click="refresh()"
          ><RotateCcw :size="18"
        /></UiIconButton>
      </div>
      <UiTabs v-model="team" class="teams" :options="choices" as="filter" aria-label="哪一隊接發" />
      <div v-if="phone && setOptions.length > 2" class="scope__set">
        <UiSelect v-model="set" :options="setOptions" aria-label="看哪一局" />
      </div>
      <UiTabs
        v-else-if="setOptions.length > 2"
        v-model="set"
        :options="setOptions"
        as="filter"
        aria-label="看哪一局"
      />
      <button
        type="button"
        class="toggle advanced"
        :aria-label="advanced ? '收起篩選' : '篩選'"
        :aria-expanded="advanced"
        @click="advanced = !advanced"
      >
        <ListFilter :size="18" /><span>{{ advanced ? '收起篩選' : '篩選' }}</span>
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
      <div v-if="advanced" class="extra">
        <label v-for="k in offered" :key="k">
          {{ scoutLabels[k] }}
          <select
            :aria-label="scoutLabels[k]"
            :value="filters[k] === undefined ? '' : JSON.stringify(filters[k])"
            @change="apply(k, $event)"
          >
            <option value="">全部</option>
            <option v-for="[id, label] in possible.get(k)" :key="id" :value="id">
              {{ id === 'null' ? '沒有記錄' : label }}
            </option>
          </select>
        </label>
        <label class="verified"
          ><input type="checkbox" v-model="verified" />只看人確認過的舉球</label
        >
      </div>
      <div v-if="active" class="chips">
        <button v-if="verified" type="button" class="toggle" @click="verified = false">
          人確認過的舉球 ×
        </button>
        <template v-for="k in allFields" :key="k">
          <button
            v-if="filters[k] !== undefined"
            type="button"
            class="toggle"
            @click="delete filters[k]"
          >
            {{ scoutLabels[k] }}：{{
              possible.get(k)?.find(item => item[0] === JSON.stringify(filters[k]))?.[1] ??
              '沒有記錄'
            }}
            ×
          </button>
        </template>
        <button type="button" class="toggle" @click="reset">清除篩選</button>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
      <p v-if="team === 'unknown'">打開一球，選是哪一隊接發。</p>
      <ScoutDistribution
        v-else-if="matches.length"
        :rows="matches"
        :player="player"
        :name-of="nameOf"
        :filters="filters"
        @choose="choose"
        @inspect="inspect"
      />
      <p v-else>沒有這樣的球。</p>
      <header ref="list" class="bar">
        <h3>
          {{ subset?.title ?? '每一球' }}<small>{{ shown.length }} 球</small>
        </h3>
        <button v-if="subset" type="button" class="toggle" @click="subset = null">顯示全部</button>
      </header>
      <p v-if="subset && !shown.length">這些球剛改過，請再選一次。</p>
      <div v-if="shown.length" class="log">
        <div class="record headings">
          <span>哪一球</span><span>接發</span><span>誰舉給誰</span><span>攻擊</span
          ><span>紀錄</span>
        </div>
        <button v-for="r in shown" :key="r.rallyId" type="button" class="record" @click="open(r)">
          <span
            >第 {{ r.setNumber }} 局 第 {{ r.ordinal }} 球<small>{{
              clockText(r.seconds ?? r.setterSeconds ?? r.attackSeconds)
            }}</small></span
          >
          <span
            >{{ r.hasReception === false ? '沒有接發' : player(r.receiverId) }}
            <small v-if="r.rotation || r.quality">{{
              [r.rotation, r.quality].filter(Boolean).join('，')
            }}</small></span
          >
          <span
            >{{
              r.hasSet === false
                ? '沒有舉球'
                : r.hasSet === null
                  ? '看不出來'
                  : player(r.setterId) + ' → ' + player(r.targetId)
            }}<small>{{
              r.hasSet && r.organization ? organizationName(r.organization) : ''
            }}</small></span
          >
          <span
            >{{
              r.hasAttack === false ? '沒有攻擊' : r.hasAttack ? player(r.attackerId) : '看不出來'
            }}<small v-if="r.result">{{ r.result }}</small></span
          >
          <span>{{ certainty(r) }}</span
          ><ChevronRight :size="16" />
        </button>
      </div>
    </template>
    <ScoutRecord
      v-if="current"
      :key="current.rallyId"
      :match="match"
      :analytics="analytics"
      :rows="teamRows"
      :row="current"
      :place="place < 0 ? undefined : `${place + 1} / ${shown.length}`"
      :stored="notes[current.rallyId] ?? {}"
      :version="entries.get(current.rallyId)?.version ?? 0"
      :editable="canEdit"
      :busy="busy"
      :error="message"
      :can-next="!!rowBy(1)"
      :can-previous="!!rowBy(-1)"
      @close="open()"
      @go="open(rowBy($event))"
      @save="store"
    />
  </section>
</template>
<style scoped>
.scout {
  font-size: var(--text-sm);
  min-width: 0;
}
.bar,
.chips,
.verified,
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
  min-height: var(--tap);
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line-2);
  border-radius: var(--r2);
  padding: 6px 10px;
  cursor: pointer;
  max-width: 100%;
  min-width: 0;
}
.toggle {
  justify-content: center;
  gap: 6px;
}
.scope {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.scope > div:first-child {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.scope h2 {
  margin: 0;
  font-size: var(--text-xl);
  font-weight: var(--weight-strong);
}
.scope .advanced {
  margin-left: auto;
}
.extra {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  align-items: end;
  gap: var(--s3);
  margin: var(--s3) 0;
  padding: var(--s4);
  border-radius: var(--r2);
  background: var(--surface);
}
.extra label:not(.verified) {
  display: grid;
  gap: 6px;
  color: var(--text-2);
  min-width: 0;
}
select {
  width: 100%;
  min-height: var(--tap);
  padding: 6px 8px;
  text-overflow: ellipsis;
}
.advanced {
  white-space: nowrap;
}
.verified {
  grid-column: 1/-1;
  cursor: pointer;
  min-height: var(--tap);
}
.chips {
  margin: 0 0 10px;
  gap: 6px;
}
.chips button {
  overflow-wrap: anywhere;
}
header.bar {
  margin-top: 20px;
  scroll-margin: 12px;
}
h3 {
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
h3 small {
  margin-left: var(--s3);
  color: var(--text-2);
  font-weight: var(--weight);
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
  font-size: var(--text-md);
  line-height: 1.4;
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
@media (max-width: 760px) {
  .scope {
    flex-wrap: nowrap;
    gap: var(--s2);
  }
  .scope > div:first-child,
  .scope .advanced span {
    display: none;
  }
  .scope .teams {
    flex: 1;
  }
  .scope__set {
    width: 104px;
    flex: none;
  }
  .scope .advanced {
    width: var(--tap);
    flex: none;
    padding: 0;
  }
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
