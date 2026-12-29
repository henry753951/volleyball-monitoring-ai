<script setup lang="ts">
import { X } from 'lucide-vue-next'
import type { RosterEditInput, RosterInput } from '~/lib/app/coreDomain'
import { ROSTER_POSITION_OPTIONS } from '~/lib/coach/rosterPositions'
import { parseRosterText, rosterProblem } from '~/utils/match/rosterText'

/** A roster is pasted as it is; what was understood stands below and can be corrected. */
const props = defineProps<{
  team: string
  /** The roster of the last match of this team. */
  last?: readonly RosterInput[]
}>()
const rows = defineModel<RosterEditInput[]>({ required: true })

const text = ref('')
/** The field for the text is open while there is no list, or when somebody wants a new one. */
const writing = ref(rows.value.length === 0)
const POSITIONS = ROSTER_POSITION_OPTIONS.map(({ value, label }) => ({
  value,
  label: value === 'UNSPECIFIED' ? '位置' : label.replace(/（.*/, ''),
}))
const problem = computed(() => rosterProblem(rows.value))

function read() {
  rows.value = parseRosterText(text.value)
}
/** A whole list was pasted: it is read, so the text has done its work. */
async function pasted() {
  // The text is in the field only after this event.
  await new Promise(resolve => setTimeout(resolve))
  if (rows.value.length < 2) return
  text.value = ''
  writing.value = false
}
function change(index: number, part: Partial<RosterEditInput>) {
  rows.value = rows.value.map((row, at) => (at === index ? { ...row, ...part } : row))
  // From here on the list is right and not the text.
  text.value = ''
  writing.value = false
}
function remove(index: number) {
  rows.value = rows.value.filter((_row, at) => at !== index)
  text.value = ''
  writing.value = !rows.value.length
}
function add() {
  rows.value = [...rows.value, { jerseyNumber: '', name: '', position: 'UNSPECIFIED' }]
  writing.value = false
}
function useLast() {
  rows.value = (props.last ?? []).map(row => ({ ...row }))
  writing.value = false
}
const valueOf = (event: Event) => (event.target as HTMLInputElement).value
</script>

<template>
  <div class="roster" role="group" :aria-label="`${team}的名單`">
    <div v-if="writing" class="roster__write">
      <textarea
        v-model="text"
        class="field"
        rows="4"
        spellcheck="false"
        :aria-label="`貼上${team}的名單`"
        placeholder="貼上名單，一行一位&#10;8 王小明 舉球&#10;12 李大同"
        @input="read"
        @paste="pasted"
      />
      <UiButton v-if="last?.length && !rows.length" variant="secondary" @click="useLast"
        >用上次的名單（{{ last.length }} 位）</UiButton
      >
    </div>
    <template v-if="rows.length">
      <ul>
        <li v-for="(row, index) in rows" :key="index">
          <input
            class="number"
            :value="row.jerseyNumber"
            inputmode="numeric"
            maxlength="3"
            placeholder="背號"
            :aria-label="`第 ${index + 1} 位的背號`"
            @change="change(index, { jerseyNumber: valueOf($event) })"
          />
          <input
            :value="row.name"
            maxlength="120"
            placeholder="名字"
            autocomplete="off"
            :aria-label="`第 ${index + 1} 位的名字`"
            @change="change(index, { name: valueOf($event) })"
          />
          <UiSelect
            :model-value="row.position"
            :options="POSITIONS"
            :class="{ unset: row.position === 'UNSPECIFIED' }"
            :aria-label="`第 ${index + 1} 位的位置`"
            @update:model-value="change(index, { position: $event as RosterEditInput['position'] })"
          />
          <button type="button" :aria-label="`拿掉${row.name || '這一位'}`" @click="remove(index)">
            <X :size="16" />
          </button>
        </li>
      </ul>
      <p v-if="problem" class="roster__problem" role="alert">{{ problem }}</p>
      <div v-if="!writing" class="roster__more">
        <span>{{ rows.length }} 位</span>
        <UiButton variant="ghost" @click="add">加一位</UiButton>
        <UiButton variant="ghost" @click="writing = true">重新貼上</UiButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.roster {
  min-width: 0;
  display: grid;
  align-content: start;
  gap: var(--s2);
}
.roster__write {
  display: grid;
  gap: var(--s2);
  justify-items: start;
}
.roster textarea {
  resize: vertical;
  background: transparent;
  font: inherit;
  font-size: var(--text-md);
  line-height: 1.6;
}
.roster textarea::placeholder {
  color: var(--text-2);
}
.roster ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.roster li {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 104px var(--tap);
  align-items: center;
  border-bottom: 1px solid var(--line);
}
.roster li input {
  width: 100%;
  min-width: 0;
  height: var(--tap);
  box-sizing: border-box;
  padding: 0 var(--s2);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-base);
}
.roster li input:focus-visible {
  outline-offset: -2px;
}
.roster li .number {
  font-family: var(--figures);
  font-weight: var(--weight-figure);
  font-variant-numeric: tabular-nums;
}
.roster li input::placeholder {
  color: var(--text-2);
  font-family: inherit;
  font-size: var(--text-md);
  font-weight: var(--weight);
}
.roster li button {
  width: var(--tap);
  height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}
.roster li :deep(.ui-select__trigger) {
  width: 100%;
  display: flex;
  border-color: transparent;
  background: transparent;
  font-size: var(--text-md);
}
@media (hover: hover) {
  .roster li button:hover {
    background: var(--hover);
    color: var(--text);
  }
}
.roster__problem {
  margin: 0;
  color: var(--bad);
  font-size: var(--text-md);
}
.roster__more {
  display: flex;
  align-items: center;
  gap: var(--s1);
}
.roster__more span {
  margin-right: auto;
  padding-left: var(--s2);
  color: var(--text-2);
  font-size: var(--text-md);
}
</style>
