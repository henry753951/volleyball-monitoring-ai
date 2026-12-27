<script setup lang="ts">
import { computed, ref } from 'vue'
import { scoutingBreakdown, type ScoutRow } from '~/utils/scouting'
import { fraction, scoutLabels } from '~/utils/scoutDisplay'

const props = defineProps<{ rows: ScoutRow[]; player: (id: string | null) => string }>()
const emit = defineEmits<{ inspect: [title: string, rows: ScoutRow[]] }>()
const fields = ['quality', 'setterId', 'attackPosition', 'attackType', 'landing', 'result'] as const
const choices = fields.map(value => ({
  value,
  label: value === 'setterId' ? '接發後誰舉球' : scoutLabels[value],
}))
const selected = ref<string>('quality')
const field = computed(() => fields.find(k => k === selected.value) ?? 'quality')
const setting = computed(() => field.value === 'setterId')
const receive = computed(() => setting.value || field.value === 'quality')
const step = computed(() => (receive.value ? '接發' : '攻擊'))
const label = computed(() => scoutLabels[field.value])
const title = (value: string) => (setting.value ? props.player(value) : value)
const table = computed(() => {
  const groupBy = receive.value ? 'receiverId' : 'attackerId'
  const status = receive.value ? 'hasReception' : 'hasAttack'
  const groups = new Map<string, ScoutRow[]>()
  const missing: ScoutRow[] = [],
    unconfirmed: ScoutRow[] = []
  for (const r of props.rows) {
    if (r[status] !== true) {
      ;(r[status] === false ? missing : unconfirmed).push(r)
      continue
    }
    const key = JSON.stringify([r.teamId, r[groupBy], setting.value ? r.quality : null])
    const group = groups.get(key) ?? []
    group.push(r)
    groups.set(key, group)
  }
  const lines = [...groups]
    .map(([key, rows]) => {
      const first = rows[0]!
      const actor = props.player(first[groupBy])
      const quality = first.quality ?? '品質未知'
      const name = setting.value ? actor + ' · ' + quality : actor
      const none = setting.value ? rows.filter(r => r.hasSet === false) : []
      const candidates = setting.value ? rows.filter(r => r.hasSet === true) : rows
      const result = scoutingBreakdown(candidates, field.value)
      const known = candidates.filter(r => !!r[field.value])
      const unknown = rows.filter(r =>
        setting.value ? r.hasSet == null || (r.hasSet && !r.setterId) : !r[field.value],
      )
      const counts = [
        { title: '全部', rows },
        { title: label.value + '可判定', rows: known },
        ...(setting.value ? [{ title: '未形成舉球', rows: none }] : []),
        { title: label.value + '未知', rows: unknown },
      ]
      return { key, actor, name, quality, rows, counts, values: result.values }
    })
    .sort((a, b) => b.rows.length - a.rows.length)
  return { lines, missing, unconfirmed }
})
</script>

<template>
  <section class="breakdown" aria-label="接發與攻擊統計">
    <UiTabs v-model="selected" :options="choices" aria-label="統計項目" as="filter" />
    <div class="guide">
      <p>每列以{{ label }}可判定的球數為分母。點選數字回看原球。</p>
      <button
        v-if="table.missing.length"
        type="button"
        @click="emit('inspect', '未形成' + step, table.missing)"
      >
        未形成{{ step }} · {{ table.missing.length }}
      </button>
      <button
        v-if="table.unconfirmed.length"
        type="button"
        @click="emit('inspect', step + '未確認', table.unconfirmed)"
      >
        {{ step }}未確認 · {{ table.unconfirmed.length }}
      </button>
    </div>
    <div v-if="table.lines.length" class="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ step }}者</th>
            <th v-if="setting" scope="col">接發品質</th>
            <th scope="col">總數</th>
            <th scope="col">可判定</th>
            <th v-if="setting" scope="col">未形成舉球</th>
            <th scope="col">未知</th>
            <th scope="col">{{ label }} · 次數與比例</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="line in table.lines" :key="line.key">
            <th scope="row">{{ line.actor }}</th>
            <td v-if="setting" class="quality">{{ line.quality }}</td>
            <td v-for="cell in line.counts" :key="cell.title">
              <button
                type="button"
                :disabled="!cell.rows.length"
                :aria-label="line.name + ' ' + cell.title + ' ' + cell.rows.length + ' 球'"
                @click="emit('inspect', line.name + ' · ' + cell.title, cell.rows)"
              >
                {{ cell.rows.length }}
              </button>
            </td>
            <td class="bands">
              <button
                v-for="part in line.values"
                :key="part.value"
                class="share"
                type="button"
                :style="{ '--share': part.ratio * 100 + '%' }"
                @click="
                  emit('inspect', line.name + ' · ' + label + ' ' + title(part.value), part.rows)
                "
              >
                <span>{{ title(part.value) }}</span>
                <strong>{{ part.count }} 次</strong>
                <span>{{ fraction(part.ratio) }}</span>
              </button>
              <span v-if="!line.values.length" class="unrated">尚無可判定資料</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="empty">這些回合還沒有確認的{{ step }}紀錄。</p>
  </section>
</template>

<style scoped>
.breakdown {
  color: var(--text);
  min-width: 0;
  padding-top: var(--s3);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.guide {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--s2);
  margin-block: var(--s3);
}
.guide p {
  margin: 0 auto 0 0;
  color: var(--text-2);
}
button {
  background: transparent;
  color: inherit;
  min-height: var(--tap);
  min-width: var(--tap);
  border: 0;
  border-radius: var(--r2);
  font: inherit;
  padding: 0 var(--s2);
  cursor: pointer;
}
button:disabled {
  color: var(--text-2);
  cursor: default;
}
button:not(:disabled):hover {
  background: var(--hover);
}
button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.guide button {
  border: 1px solid var(--line);
  padding: 0 var(--s3);
}
.scroll {
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--r3);
  background: var(--surface);
}
table {
  width: 100%;
  border-collapse: collapse;
  line-height: 1.4;
}
td,
th {
  text-align: center;
  padding: var(--s2) var(--s1);
  border-bottom: 1px solid var(--line);
}
tr:last-child td,
tbody tr:last-child th {
  border-bottom: none;
}
thead th {
  background: var(--surface-2);
  color: var(--text-2);
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  padding: var(--s3) var(--s2);
  white-space: nowrap;
}
tbody th {
  min-width: 5em;
  max-width: 13em;
  overflow-wrap: anywhere;
}
th:first-child,
th:last-child,
.quality,
.bands {
  text-align: left;
  padding-inline: var(--s4);
}
.quality {
  min-width: 5em;
  max-width: 14em;
  overflow-wrap: anywhere;
}
.bands {
  min-width: 15rem;
  width: 42%;
}
.share {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(4em, 1fr) auto 5em;
  align-items: center;
  gap: var(--s1);
  text-align: left;
  position: relative;
  overflow-wrap: anywhere;
  isolation: isolate;
}
.share::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 3px auto 3px 0;
  width: var(--share);
  border-radius: var(--r1);
  background: color-mix(in srgb, var(--good) 13%, transparent);
  border-left: 3px solid var(--good);
  box-sizing: border-box;
}
.share span:last-child {
  text-align: right;
}
.unrated,
.empty {
  color: var(--text-2);
}
.empty {
  margin: 0;
  text-align: center;
  padding: var(--s6) var(--s3);
}
</style>
