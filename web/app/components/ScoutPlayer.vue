<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { scoutRoster } from '~/utils/scoutDisplay'
import type { ScoutRow } from '~/utils/scouting'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  playerId: string
  teamId: string
  setNumber: number | null
}>()
const emit = defineEmits<{ reviewing: [active: boolean] }>()
const { rows, error, loading, refresh } = useScouting(
  () => props.match,
  () => props.analytics,
)
const own = computed(() =>
  rows.value.filter(
    r =>
      r.matchId === props.match.id &&
      r.teamId === props.teamId &&
      (props.setNumber === null || r.setNumber === props.setNumber),
  ),
)
const roles = [
  { value: 'receiverId', label: '接發', stage: 'hasReception', time: 'seconds' },
  { value: 'setterId', label: '舉球', stage: 'hasSet', time: 'setterSeconds' },
  { value: 'attackerId', label: '攻擊', stage: 'hasAttack', time: 'attackSeconds' },
  { value: 'targetId', label: '傳球對象', stage: 'hasSet', time: 'setterSeconds' },
] as const
const roster = computed(() => scoutRoster(props.analytics))
const groups = computed(() =>
  roles.map(role => {
    const known = own.value.filter(
      r => r[role.stage] === true && r[role.value] && r.sources[role.value] !== 'unknown',
    )
    const plays = known.filter(r => r[role.value] === props.playerId)
    return { ...role, plays, count: known.length ? plays.length : '—', disabled: !plays.length }
  }),
)
const roleOptions = computed(() =>
  groups.value.map(({ value, label, count, disabled }) => ({ value, label, count, disabled })),
)
const selected = ref<string>('')
const current = computed(
  () =>
    groups.value.find(g => g.value === selected.value && !g.disabled) ??
    groups.value
      .slice(0, 3)
      .sort((a, b) => b.plays.length - a.plays.length)
      .find(g => !g.disabled) ??
    groups.value.find(g => !g.disabled),
)
const role = computed({
  get: () => current.value?.value ?? '',
  set: (value: string) => {
    selected.value = value
  },
})
const passing = computed(() => role.value === 'setterId')
const all = '*'
const partner = ref(all)
const pairs = computed(() => {
  const index = new Map<string, ScoutRow[]>()
  for (const row of current.value?.plays ?? []) {
    const key = passing.value ? 'targetId' : 'setterId'
    const id = row[key]
    const known =
      row.hasSet === true &&
      id &&
      row.sources[key] !== 'unknown' &&
      props.playerId !== id &&
      roster.value.players.get(id)?.team_id === props.teamId
    const who = row.hasSet === false ? '!none' : known ? id : '!unknown'
    const list = index.get(who) ?? []
    list.push(row)
    index.set(who, list)
  }
  return [...index]
    .map(([value, plays]) => ({
      value,
      plays,
      count: plays.length,
      label:
        value === '!none' ? '未舉球' : value === '!unknown' ? '未知' : roster.value.player(value),
    }))
    .sort(
      (a, b) =>
        Number(a.value.startsWith('!')) - Number(b.value.startsWith('!')) || b.count - a.count,
    )
})
const options = computed(() => [
  { value: all, label: '全部', count: current.value?.plays.length },
  ...pairs.value.map(({ value, label, count }) => ({ value, label, count })),
])
const clips = computed(
  () => pairs.value.find(p => p.value === partner.value)?.plays ?? current.value?.plays ?? [],
)
const estimated = computed(() =>
  clips.value.some(
    row =>
      current.value &&
      (row.sources[current.value.value] === 'machine' ||
        row.sources[passing.value ? 'targetId' : 'setterId'] === 'machine'),
  ),
)
const picked = ref('')
const asked = ref(0)
const index = computed(() => clips.value.findIndex(r => r.rallyId === picked.value))
const active = computed(() => clips.value[index.value])
const at = computed(() => (active.value && current.value ? active.value[current.value.time] : null))
const review = useTemplateRef<HTMLElement>('review')
const selectedClip = useTemplateRef<HTMLElement>('clipList')
function show(i: number) {
  const row = clips.value[i]
  if (!row) return
  picked.value = row.rallyId
  asked.value++
  void nextTick(() => {
    selectedClip.value
      ?.querySelector<HTMLElement>('[aria-pressed=true]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    review.value?.scrollIntoView?.({ block: 'nearest' })
  })
}
function close() {
  picked.value = ''
}
watch(
  [() => props.match.id, () => props.playerId, () => props.teamId, () => props.setNumber],
  () => {
    selected.value = ''
    partner.value = all
    close()
  },
)
watch(role, () => {
  partner.value = all
  close()
})
watch(partner, close)
watch(pairs, items => {
  if (!items.some(item => item.value === partner.value)) partner.value = all
})
watch(
  () => !!active.value && !error.value && !loading.value,
  playing => emit('reviewing', playing),
  { immediate: true },
)
onBeforeUnmount(() => emit('reviewing', false))
</script>
<template>
  <section class="scout-player" aria-label="接發後第一波">
    <button v-if="error" type="button" @click="refresh()">第一波資料讀取失敗，重試</button>
    <UiSkeleton v-else-if="loading" :count="1" row="104px" />
    <template v-else-if="current">
      <div class="line">
        <strong>接發後第一波<span v-if="estimated"> · 含推測</span></strong>
        <UiTabs
          v-model="role"
          :options="roleOptions"
          fill
          aria-label="球員第一波動作"
          as="filter"
        />
      </div>
      <div class="line">
        <span>{{ passing ? '傳給' : '舉球者' }}</span>
        <UiTabs
          v-model="partner"
          :options="options"
          aria-label="配合球員"
          as="filter"
          variant="line"
        />
      </div>
      <div ref="clipList" class="clips" aria-label="回看第一波" role="group">
        <button
          v-for="(row, i) in clips"
          :key="row.rallyId"
          type="button"
          :aria-pressed="picked === row.rallyId"
          @click="show(i)"
        >
          <Play :size="13" aria-hidden="true" />第 {{ row.setNumber }} 局 {{ row.ordinal }} 球
          <span v-if="role === 'receiverId' && row.quality">{{ row.quality }}</span>
          <span v-else-if="role === 'attackerId' && row.result">{{ row.result }}</span>
        </button>
      </div>
      <div v-if="active" ref="review" class="review">
        <div class="toolbar">
          <button type="button" :disabled="!index" @click="show(index - 1)">
            <ChevronLeft :size="18" />上一球
          </button>
          <strong>{{ index + 1 }} / {{ clips.length }}</strong>
          <button type="button" :disabled="index === clips.length - 1" @click="show(index + 1)">
            下一球<ChevronRight :size="18" />
          </button>
          <button type="button" class="close" aria-label="關閉第一波回看" @click="close">
            <X :size="16" />關閉
          </button>
        </div>
        <WatchRallyPlayer
          :analytics="analytics"
          class="scout-video"
          :match="match"
          :rally-id="active.rallyId"
          :at="at"
          :asked="asked"
          :focus="playerId"
          from="players"
        />
      </div>
    </template>
    <p v-else>這名球員尚無第一波紀錄</p>
  </section>
</template>
<style scoped>
.scout-player {
  margin: 0 0 var(--s4);
  font-size: var(--text-sm);
  min-width: 0;
}
.line,
.clips,
.toolbar,
button {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.line {
  gap: var(--s3);
}
.line strong span {
  font-weight: var(--weight);
}
.line:first-child > :last-child {
  max-width: min(100%, 460px);
}

.line > :first-child {
  flex: none;
  min-width: 6em;
}
.line + .line {
  margin-block: 4px;
}
span,
p {
  color: var(--text-2);
}
button {
  border: 0;
  background: var(--surface);
  min-height: var(--tap);
  font: inherit;
  white-space: nowrap;
  color: inherit;
  cursor: pointer;
  border-radius: var(--r2);
  padding: 0 var(--s3);
}
button[aria-pressed='true'],
button:not(:disabled):hover {
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--text-2);
}
button:disabled {
  cursor: default;
  color: var(--text-2);
}
button:focus-visible {
  outline-offset: -2px;
}
.clips {
  overflow-x: auto;
  padding-bottom: 4px;
  overscroll-behavior-x: contain;
}
.clips button {
  flex: none;
}
.review {
  container-type: inline-size;
  max-width: 960px;
  margin: 0 auto;
}
.scout-video {
  height: min(calc(56.25cqw + 180px), max(400px, 70dvh));
}
.toolbar {
  flex-wrap: wrap;
  margin: 6px 0;
  gap: 4px;
}
.toolbar button {
  padding: 0 var(--s2);
  gap: 3px;
}
.close {
  margin-left: auto;
}
@container (max-width:580px) {
  .line:first-child {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .line > :first-child {
    min-width: 0;
  }
  .line + .line {
    gap: 4px;
  }
}
</style>
