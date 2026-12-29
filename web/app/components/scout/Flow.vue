<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight, Check, ChevronDown, ChevronUp } from 'lucide-vue-next'
import { scoutingBreakdown, type ScoutFilter, type ScoutRow } from '~/utils/scout/scouting'

const stages = [
  { role: 'receiverId', key: 'hasReception', label: '接發', title: '誰接發' },
  { role: 'setterId', key: 'hasSet', label: '舉球', title: '誰舉球' },
  { role: 'attackerId', key: 'hasAttack', label: '攻擊', title: '誰攻擊' },
] as const
type Role = (typeof stages)[number]['role']
const props = defineProps<{
  rows: ScoutRow[]
  player: (id: string | null) => string
  nameOf?: (id: string) => string
  filters?: ScoutFilter
}>()
const emit = defineEmits<{
  choose: [role: Role, value: string]
  inspect: [title: string, rows: ScoutRow[]]
}>()
const expanded = ref(false)
const columns = computed(() =>
  stages.map(({ role, key, label, title }) => {
    const rows = props.rows.filter(r => r[key] === true)
    const { values, unknown } = scoutingBreakdown(rows, role)
    return { role, label, title, rows, values, unknown }
  }),
)
const more = computed(() => columns.value.some(c => c.values.length > 3))
</script>
<template>
  <div class="flow">
    <div class="columns">
      <section v-for="(col, i) in columns" :key="col.role" :aria-label="col.label">
        <header>
          <button
            type="button"
            :disabled="!col.rows.length"
            @click="emit('inspect', col.label, col.rows)"
          >
            <strong>{{ col.title }}</strong>
            <span>{{ col.rows.length ? col.rows.length + ' 球' : '' }}</span>
          </button>
          <ArrowRight v-if="i !== 2" :size="16" aria-hidden="true" />
        </header>
        <button
          v-for="entry in col.values.slice(0, expanded ? undefined : 3)"
          :key="entry.value"
          class="actor"
          type="button"
          :aria-label="col.label + ' ' + player(entry.value) + ' ' + entry.count + ' 次'"
          :aria-pressed="filters?.[col.role] === entry.value"
          @click="emit('choose', col.role, entry.value)"
        >
          <i aria-hidden="true" :style="{ width: (100 * entry.count) / col.rows.length + '%' }" />
          <span
            ><strong>{{ player(entry.value) }}</strong
            ><small v-if="nameOf">{{ nameOf(entry.value) }}</small></span
          >
          <Check v-if="filters?.[col.role] === entry.value" :size="14" aria-hidden="true" />
          <b>{{ entry.count }}</b>
        </button>
        <button
          v-if="col.unknown"
          class="unknown"
          type="button"
          @click="
            emit(
              'inspect',
              col.label + '，看不出是誰',
              col.rows.filter(r => !r[col.role]),
            )
          "
        >
          看不出是誰 {{ col.unknown }}
        </button>
        <span v-if="!col.rows.length" class="empty">尚無紀錄</span>
      </section>
    </div>
    <button
      v-if="more"
      type="button"
      class="more"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      {{ expanded ? '收起' : '所有球員' }}
      <ChevronUp v-if="expanded" :size="16" aria-hidden="true" /><ChevronDown
        v-else
        :size="16"
        aria-hidden="true"
      />
    </button>
  </div>
</template>
<style scoped>
.flow {
  margin-top: 12px;
}
.columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: clamp(10px, 3vw, 36px);
}
section {
  min-width: 0;
}
header {
  position: relative;
}
header svg {
  position: absolute;
  right: clamp(-26px, -2.3vw, -12px);
  top: 14px;
  color: var(--text-2);
}
button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  width: 100%;
  min-height: var(--tap);
  font: inherit;
  text-align: left;
  color: inherit;
  background: none;
  border: 0;
  border-radius: var(--r2);
  padding: 0 10px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
header button {
  padding: 0 3px;
  font-size: var(--text-md);
}
header span,
.unknown,
.empty {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.actor {
  min-height: 52px;
  position: relative;
  background: var(--surface);
  overflow: hidden;
  margin-bottom: 5px;
}
.actor small {
  display: block;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
}
.actor span {
  min-width: 0;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
.actor b {
  margin-left: auto;
  font-size: var(--text-lg);
  font-family: var(--figures);
}
.actor i {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 3px;
  background: var(--scout-kit, var(--text-2));
}
.actor[aria-pressed='true'],
button:not(:disabled):hover {
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-2);
}
.actor[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px var(--text);
}
.empty {
  display: block;
  margin-top: 10px;
}
button:disabled {
  cursor: default;
}
.more {
  width: max-content;
  margin: auto;
  justify-content: center;
  color: var(--text-2);
}
@media (max-width: 520px) {
  .columns {
    gap: 8px;
  }
  header button {
    font-size: var(--text-sm);
    padding: 0;
    justify-content: flex-start;
    gap: 5px;
    flex-wrap: wrap;
    align-content: center;
  }
  header svg {
    display: none;
  }
  .actor,
  .unknown {
    padding: 0 6px;
  }
  .actor svg {
    display: none;
  }
}
</style>
