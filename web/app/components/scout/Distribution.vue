<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  scoutingDistribution,
  scoutingPaths,
  type ScoutFilter,
  type ScoutRow,
} from '~/utils/scout/scouting'
import { fraction, organizationName } from '~/utils/scout/scoutDisplay'
const props = defineProps<{
  rows: ScoutRow[]
  filters?: ScoutFilter
  player: (id: string | null) => string
  nameOf?: (id: string) => string
}>()
const emit = defineEmits<{
  choose: [role: 'receiverId' | 'setterId' | 'attackerId', value: string]
  inspect: [title: string, rows: ScoutRow[]]
}>()
const table = computed(() => scoutingDistribution(props.rows))
const paths = computed(() =>
  scoutingPaths(
    props.rows.filter(
      r => r.hasReception === true && r.receiverId !== r.setterId && r.setterId !== r.attackerId,
    ),
  ),
)
const targets = computed(() =>
  [...new Set(table.value.flatMap(g => g.targets.map(t => t.targetId)))].sort((a, b) =>
    props.player(a).localeCompare(props.player(b), 'zh', { numeric: true }),
  ),
)
const current = ref('path')
const tabs = [
  { label: '誰接、誰舉、誰打', value: 'path' },
  { label: '舉給誰', value: 'matrix' },
  { label: '接發和攻擊', value: 'detail' },
]
const shown = computed(() => props.rows.filter(r => r.hasSet === true))
const known = computed(() => shown.value.filter(r => r.targetId).length)
const wide = ref(false)
</script>
<template>
  <div class="report">
    <UiTabs v-model="current" variant="line" :options="tabs" aria-label="接發分析" />
    <template v-if="current === 'matrix'">
      <div class="summary">
        <span
          >有舉球 <b>{{ shown.length }}</b></span
        >
        <span
          >知道舉給誰 <b>{{ known }}</b></span
        >
        <button
          type="button"
          :disabled="known === shown.length"
          @click="
            emit(
              'inspect',
              '看不出舉給誰',
              shown.filter(r => !r.targetId),
            )
          "
        >
          看不出舉給誰 <b>{{ shown.length - known }}</b>
        </button>
      </div>
      <div v-if="table.length" class="stack">
        <div v-for="g in table" :key="JSON.stringify([g.setterId, g.organization, g.quality])">
          <button
            class="who"
            type="button"
            @click="emit('inspect', player(g.setterId) + ' 舉球', g.rows)"
          >
            <b>{{ player(g.setterId) }} 舉球</b> <span>知道 {{ g.known }} / {{ g.total }}</span>
          </button>
          <small v-if="g.organization || g.quality">{{
            [g.organization && organizationName(g.organization), g.quality]
              .filter(Boolean)
              .join(' · ')
          }}</small>
          <div class="to">
            <button
              v-for="t in g.targets"
              :key="t.targetId"
              class="cell"
              type="button"
              :style="{ '--share': t.ratio }"
              @click="emit('inspect', player(g.setterId) + ' 舉給 ' + player(t.targetId), t.rows)"
            >
              <span>{{ player(t.targetId) }}</span
              ><b>{{ fraction(t.ratio) }}</b
              ><small>{{ t.count }} 次</small>
            </button>
            <button
              v-if="g.unknown"
              type="button"
              @click="
                emit(
                  'inspect',
                  '看不出舉給誰',
                  g.rows.filter(r => !r.targetId),
                )
              "
            >
              看不出 {{ g.unknown }} 次
            </button>
          </div>
        </div>
      </div>
      <div v-if="table.length" class="matrix">
        <table>
          <thead>
            <tr>
              <th>舉球的人</th>
              <th>接發品質</th>
              <th>知道 / 全部</th>
              <th v-for="id in targets" :key="id">{{ player(id) }}</th>
              <th>看不出</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in table" :key="JSON.stringify([g.setterId, g.organization, g.quality])">
              <th scope="row">
                <button
                  type="button"
                  @click="emit('inspect', player(g.setterId) + ' 舉球', g.rows)"
                >
                  {{ player(g.setterId) }}
                </button>
              </th>
              <td>
                {{
                  [g.organization && organizationName(g.organization), g.quality]
                    .filter(Boolean)
                    .join(' · ') || '—'
                }}
              </td>
              <td>
                <button type="button" @click="emit('inspect', '這組舉球', g.rows)">
                  {{ g.known }} / {{ g.total }}
                </button>
              </td>
              <td v-for="id in targets" :key="id">
                <template v-for="t in g.targets.filter(x => x.targetId === id)" :key="t.targetId">
                  <button
                    type="button"
                    class="cell"
                    :style="{ '--share': t.ratio }"
                    @click="emit('inspect', player(g.setterId) + ' 舉給 ' + player(id), t.rows)"
                  >
                    <b>{{ fraction(t.ratio) }}</b
                    ><small>{{ t.count }} 次</small>
                  </button>
                </template>
                <span v-if="!g.targets.some(t => t.targetId === id)" class="zero">{{
                  g.known ? '0' : '—'
                }}</span>
              </td>
              <td>
                <button
                  type="button"
                  :disabled="!g.unknown"
                  @click="
                    emit(
                      'inspect',
                      '看不出舉給誰',
                      g.rows.filter(r => !r.targetId),
                    )
                  "
                >
                  {{ g.unknown }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else>還沒有舉球紀錄。在下面打開一球，補上誰舉給誰。</p>
    </template>
    <template v-else-if="current === 'path'">
      <ScoutFlow
        :rows="rows"
        :filters="filters"
        :player="player"
        :name-of="nameOf"
        @choose="(field, value) => emit('choose', field, value)"
        @inspect="(title, items) => emit('inspect', title, items)"
      />
      <h3 v-if="paths.length">最常出現的組合</h3>
      <div class="paths">
        <button
          v-for="path in paths.slice(0, wide ? undefined : 6)"
          :key="[path.receiverId, path.setterId, path.attackerId].join('-')"
          type="button"
          @click="
            emit(
              'inspect',
              [path.receiverId, path.setterId, path.attackerId].map(player).join(' → '),
              path.rows,
            )
          "
        >
          <span
            >{{ player(path.receiverId) }}　→　{{ player(path.setterId) }}　→　{{
              player(path.attackerId)
            }}</span
          ><b>{{ path.count }} 次</b>
        </button>
      </div>
      <p v-if="!paths.length">還沒有三個人都看得出來的球。</p>
      <button v-if="paths.length > 6" type="button" @click="wide = !wide">
        {{ wide ? '收起' : '全部 ' + paths.length + ' 組' }}
      </button>
    </template>
    <ScoutBreakdown
      v-else
      :rows="rows"
      :player="player"
      @inspect="(title, items) => emit('inspect', title, items)"
    />
  </div>
</template>
<style scoped>
.report {
  min-width: 0;
}
.summary,
.paths button {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 22px;
}
.summary {
  margin: 10px 0;
  color: var(--text-2);
}
.summary b {
  font-size: var(--text-lg);
  color: var(--text);
  margin-inline-start: 4px;
}
.matrix {
  overflow: auto;
  max-height: min(55dvh, 520px);
  border: 1px solid var(--line);
  border-radius: 10px;
}
table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  white-space: nowrap;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
td,
th {
  padding: 4px;
  border-bottom: 1px solid var(--line);
  min-width: 78px;
}
thead th,
tbody th {
  background: var(--surface);
  position: sticky;
  z-index: 1;
}
thead th {
  top: 0;
  padding: 11px 8px;
  font-weight: 500;
  color: var(--text-2);
}
th:first-child {
  left: 0;
}
thead th:first-child {
  z-index: 2;
}
tbody tr:last-child > * {
  border-bottom: none;
}
button {
  cursor: pointer;
  color: inherit;
  min-height: var(--tap);
  font: inherit;
  border: none;
  border-radius: 6px;
  background: none;
}
.cell,
td button,
th button {
  width: 100%;
}
.cell {
  background: color-mix(in srgb, var(--text) calc(4% + var(--share) * 16%), transparent);
  display: grid;
  gap: 1px;
  align-content: center;
  min-height: 52px;
}
small,
.zero,
p {
  color: var(--text-2);
}
button:disabled {
  cursor: default;
}
button:not(:disabled):hover {
  box-shadow: inset 0 0 0 1px var(--text-2);
}
h3 {
  font-size: var(--text-md);
  margin: 14px 0 8px;
}
.paths {
  display: grid;
  gap: 6px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr));
}
.paths button {
  min-height: var(--tap);
  overflow-wrap: anywhere;
  justify-content: space-between;
  padding: 10px 14px;
  background: var(--surface);
}
.stack {
  display: none;
}
p {
  margin-block: 10px;
}
@media (max-width: 760px) {
  .matrix {
    display: none;
  }
  .stack {
    display: grid;
    gap: 12px;
  }
  .stack > div {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 4px 12px 12px;
  }
  .who {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 0;
  }
  .to {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(80px, 1fr));
    gap: 6px;
    margin-top: 8px;
  }
  .to .cell {
    min-height: 68px;
  }
}
</style>
