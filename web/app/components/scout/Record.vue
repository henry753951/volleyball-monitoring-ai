<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, Ellipsis } from 'lucide-vue-next'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { ReplayTouch } from '~/utils/replay/replayTouches'
import { scoutLabels } from '~/utils/scout/scoutDisplay'
import {
  confirmedNote,
  likelyPlayers,
  SCOUT_STEPS,
  tidyNote,
  withActor,
  wordsFor,
  type ScoutStep,
  type ScoutWordField,
} from '~/utils/scout/scoutEntry'
import {
  scoutingRows,
  type ScoutFields,
  type ScoutNote,
  type ScoutRow,
} from '~/utils/scout/scouting'

/**
 * One rally, checked where it is seen: the film with all its touches, and below it the three touches
 * of the first pass side by side. A number is changed where it stands. What the machine got right
 * takes one press, and the next rally is there.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  rows: readonly ScoutRow[]
  row: ScoutRow
  stored: ScoutNote
  version: number
  editable: boolean
  busy: boolean
  error: string
  canNext: boolean
  canPrevious: boolean
  /** Which of how many. */
  place?: string
}>()
const emit = defineEmits<{
  close: []
  go: [by: 1 | -1]
  save: [team: string, note: ScoutNote, version: number, next: 1 | -1 | null]
}>()
// Keep an edit tied to the version the scout actually opened, even if somebody else saves first.
const version = props.version
const saved = props.stored
const changes = ref<ScoutNote>({ ...saved })
const dirty = computed(() => JSON.stringify(changes.value) !== JSON.stringify(saved))
const row = computed(
  () =>
    scoutingRows(props.analytics, { [props.row.rallyId]: changes.value }, props.match).find(
      r => r.rallyId === props.row.rallyId,
    ) ?? props.row,
)
const team = computed(() => changes.value.teamId ?? row.value.teamId)
const teams = computed(() => props.match.teams.map(item => ({ value: item.id, label: item.name })))
const players = computed(
  () => new Map(props.analytics.players.map(player => [player.roster_entry_id, player])),
)
const side = computed(() => (team.value === props.match.teams[0]?.id ? 'home' : 'away'))
const warning = ref('')
function change(next: ScoutNote) {
  if (!props.editable || props.busy) return
  changes.value = next
  warning.value = ''
}
function changeTeam(id: string) {
  if (id === team.value) return
  change({ teamId: id })
}

/* The film */
const at = ref<number | null>(props.row.seconds)
const asked = ref(1)
const player = useTemplateRef<{ toggle: () => void }>('player')
/** The one that is asked about now; the first that nobody knows yet. */
const step = ref<ScoutStep['key']>(
  SCOUT_STEPS.find(item => row.value[item.key] !== false && !row.value[item.actor])?.key ??
    'hasReception',
)
const active = computed(() => SCOUT_STEPS.find(item => item.key === step.value)!)
function show(item: ScoutStep) {
  step.value = item.key
  const seconds = row.value[item.at]
  if (seconds === null) return
  at.value = seconds
  asked.value += 1
}
/** A press on the line of the film opens what is asked about that touch. */
const CLOSE_S = 0.12
function onTouch(touch: ReplayTouch) {
  const found = SCOUT_STEPS.find(item => {
    const seconds = row.value[item.at]
    return seconds !== null && Math.abs(seconds - touch.seconds) < CLOSE_S
  })
  if (found) step.value = found.key
}

/* Who */
const likely = computed(() =>
  likelyPlayers(props.analytics, { ...row.value, teamId: team.value }, active.value.actor),
)
const choose = (item: ScoutStep, id: string) =>
  change(withActor(changes.value, item.actor, row.value[item.actor] === id ? null : id))
/** With both answers there the next touch is asked about. */
function onward(item: ScoutStep) {
  const next = SCOUT_STEPS[SCOUT_STEPS.indexOf(item) + 1]
  if (next && happened(next)) show(next)
}
function missing(item: ScoutStep) {
  const gone = row.value[item.key] === false
  change({ ...changes.value, [item.key]: gone ? null : false })
  if (!gone) onward(item)
}
const personAt = (item: ScoutStep) => players.value.get(row.value[item.actor] ?? '') ?? null
const guessed = (item: ScoutStep) =>
  Boolean(row.value[item.actor]) && row.value.sources[item.actor] === 'machine'

/* How */
const QUESTIONS: Record<ScoutStep['key'], ScoutWordField | 'organization'> = {
  hasReception: 'quality',
  hasSet: 'organization',
  hasAttack: 'result',
}
const ORGANIZATION = [
  { value: 'normal', label: '正常組織' },
  { value: 'repair', label: '修正球' },
]
function answers(item: ScoutStep) {
  const field = QUESTIONS[item.key]
  return field === 'organization'
    ? ORGANIZATION
    : wordsFor(field, props.rows, row.value[field]).map(value => ({ value, label: value }))
}
const answered = (item: ScoutStep) => row.value[QUESTIONS[item.key]]
const answerLabel = (item: ScoutStep) =>
  answers(item).find(option => option.value === answered(item))?.label
function answer(item: ScoutStep, value: string) {
  const field = QUESTIONS[item.key]
  const taken = answered(item) === value
  change({ ...changes.value, [field]: taken ? null : value })
  if (!taken && personAt(item)) onward(item)
}
/** Without a reception there is no first pass, and without an attack nothing to judge. */
const happened = (item: ScoutStep) =>
  row.value[item.key] !== false && (item.key === 'hasReception' || row.value.hasReception !== false)

/* What few write down. It has a window of its own, so the page never grows. */
const others = ref(false)
const TEXTS = ['receiveType', 'rotation', 'occurrence', 'landing', 'ruleVersion', 'notes'] as const
const WORDS = ['attackPosition', 'attackType'] as const
const textOf = (event: Event) => (event.target as HTMLInputElement).value.trim() || null
const setText = (key: keyof ScoutFields, value: string | null) =>
  change({ ...changes.value, [key]: value })
function setPosition(index: number, id: string | null) {
  const lineup = row.value.lineup.map(item => (item === id ? null : item))
  lineup[index] = id
  change({ ...changes.value, lineup })
}
const bench = computed(() => props.analytics.players.filter(item => item.team_id === team.value))
const filled = computed(
  () =>
    [...TEXTS, ...WORDS].filter(key => row.value[key]).length +
    (row.value.lineup.some(Boolean) ? 1 : 0),
)

/* On to the next */
const complete = computed(() => SCOUT_STEPS.every(item => !happened(item) || personAt(item)))
const unconfirmed = computed(() => SCOUT_STEPS.some(guessed))
const leaving = ref(false)
function store(next: 1 | -1 | null, confirm: boolean) {
  if (!team.value || props.busy) return
  const note = tidyNote(confirm ? confirmedNote(changes.value, row.value) : changes.value)
  if (note.targetId && note.targetId === (note.setterId ?? row.value.setterId)) {
    warning.value = '舉球和攻擊是同一個人，請改其中一個。'
    return
  }
  emit('save', team.value, note, version, next)
}
/** Whatever was changed is kept, also on the way back. */
function go(by: 1 | -1) {
  if (props.editable && dirty.value) store(by, false)
  else emit('go', by)
}
function confirm() {
  if (props.editable && team.value && (dirty.value || unconfirmed.value))
    store(props.canNext ? 1 : null, true)
  else if (props.canNext) emit('go', 1)
  else emit('close')
}
function close() {
  if (props.busy) return
  if (props.editable && dirty.value) leaving.value = true
  else emit('close')
}
const forward = computed(() => {
  const end = props.canNext ? '下一球' : '完成'
  if (props.busy) return '儲存中'
  if (!props.editable || (!dirty.value && !unconfirmed.value)) return end
  return complete.value && !dirty.value ? `對，${end}` : `存好，${end}`
})
function onKey(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey || others.value) return
  const target = event.target as Element
  if (target.closest('input, textarea, select, [role="slider"]')) return
  if (event.key === 'Enter' && !target.closest('button, a')) confirm()
  else if (event.code === 'Space' && !target.closest('button, a')) player.value?.toggle()
  else if (event.key === 'ArrowLeft' && props.canPrevious) go(-1)
  else if (event.key === 'ArrowRight' && props.canNext) go(1)
  else return
  event.preventDefault()
}
</script>

<template>
  <UiAnimatedModal
    open
    width="full"
    height="tall"
    :title="`第 ${row.setNumber} 局 第 ${row.ordinal} 球`"
    :description="place"
    @close="close"
  >
    <div class="entry" :style="{ '--kit': `var(--${side})` }" @keydown="onKey">
      <WatchRallyPlayer
        ref="player"
        class="entry__film"
        bare
        :match="match"
        :rally-id="row.rallyId"
        :at="at"
        :until="at === null ? null : at + 2.6"
        :asked="asked"
        from="stats"
        @touch="onTouch"
      />
      <ol class="entry__steps" aria-label="第一波進攻">
        <li
          v-for="item in SCOUT_STEPS"
          :key="item.key"
          :class="{ now: step === item.key, none: !happened(item) }"
          :style="{ '--hit': `var(--hit-${item.group})` }"
        >
          <button
            type="button"
            class="entry__line"
            :aria-expanded="step === item.key"
            :aria-label="`${item.label}：${personAt(item) ? `${personAt(item)!.jersey_number} 號 ${personAt(item)!.name}` : happened(item) ? '還不知道是誰' : '沒有'}`"
            @click="show(item)"
          >
            <b v-if="!happened(item)">–</b>
            <b v-else-if="personAt(item)" class="known">{{ personAt(item)!.jersey_number }}</b>
            <b v-else class="open">?</b>
            <span
              ><strong><i />{{ item.label }}</strong
              ><small>{{
                !happened(item)
                  ? `沒有${item.label}`
                  : [personAt(item)?.name ?? '誰？', answerLabel(item)].filter(Boolean).join(' · ')
              }}</small></span
            >
            <em v-if="guessed(item)">AI 判讀</em>
            <Check
              v-else-if="row.sources[item.actor] === 'manual' && personAt(item)"
              :size="18"
              aria-label="人確認過"
            />
          </button>
          <div v-if="step === item.key" class="entry__ask">
            <template v-if="happened(item) && team">
              <div class="people near" role="group" aria-label="這幾球在場上">
                <button
                  v-for="person in likely.near"
                  :key="person.roster_entry_id"
                  type="button"
                  :disabled="!editable"
                  :aria-pressed="row[item.actor] === person.roster_entry_id"
                  :aria-label="`${person.jersey_number} 號 ${person.name}`"
                  @click="choose(item, person.roster_entry_id)"
                >
                  <b>{{ person.jersey_number }}</b
                  ><span>{{ person.name.split(/\s+/).at(-1) }}</span>
                </button>
              </div>
              <div class="people" role="group" aria-label="其他人">
                <button
                  v-for="person in likely.others"
                  :key="person.roster_entry_id"
                  type="button"
                  :disabled="!editable"
                  :aria-pressed="row[item.actor] === person.roster_entry_id"
                  :aria-label="`${person.jersey_number} 號 ${person.name}`"
                  :title="person.name"
                  @click="choose(item, person.roster_entry_id)"
                >
                  <b>{{ person.jersey_number }}</b>
                </button>
              </div>
              <div
                class="entry__answers"
                role="group"
                :aria-label="scoutLabels[QUESTIONS[item.key]]"
              >
                <button
                  v-for="option in answers(item)"
                  :key="option.value"
                  type="button"
                  :disabled="!editable"
                  :aria-pressed="answered(item) === option.value"
                  @click="answer(item, option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </template>
            <button
              v-if="editable && team"
              type="button"
              class="entry__none"
              :aria-pressed="!happened(item)"
              @click="missing(item)"
            >
              {{ happened(item) ? `這球沒有${item.label}` : `其實有${item.label}` }}
            </button>
          </div>
        </li>
      </ol>
    </div>
    <template #footer>
      <div v-if="leaving" class="entry__foot">
        <span>這球改過了，還沒存。</span>
        <UiButton variant="ghost" @click="emit('close')">不要存</UiButton>
        <UiButton @click="store(null, false)">存好再關</UiButton>
      </div>
      <div v-else class="entry__foot">
        <UiTabs
          :model-value="team ?? ''"
          :options="teams"
          as="filter"
          aria-label="哪一隊接發"
          :disabled="!editable"
          @update:model-value="changeTeam($event)"
        />
        <UiPopover v-model:open="others" side="top" align="start" aria-label="其他紀錄">
          <template #trigger
            ><UiButton variant="ghost" :disabled="!team"
              ><Ellipsis :size="20" />其他紀錄{{ filled ? ` ${filled}` : '' }}</UiButton
            ></template
          >
          <fieldset class="others" :disabled="!editable">
            <div v-for="key in WORDS" :key="key" role="group" :aria-label="scoutLabels[key]">
              <span>{{ scoutLabels[key] }}</span>
              <button
                v-for="word in wordsFor(key, rows, row[key])"
                :key="word"
                type="button"
                :aria-pressed="row[key] === word"
                @click="setText(key, row[key] === word ? null : word)"
              >
                {{ word }}
              </button>
            </div>
            <label v-for="key in TEXTS" :key="key" :class="{ wide: key === 'notes' }"
              >{{ scoutLabels[key]
              }}<input
                :value="row[key] ?? ''"
                :maxlength="key === 'notes' ? 1000 : 100"
                @change="setText(key, textOf($event))"
            /></label>
            <div class="six" role="group" aria-label="場上六人">
              <span>場上六人</span>
              <select
                v-for="n in 6"
                :key="n"
                :aria-label="`位置 ${n}`"
                :value="row.lineup[n - 1] ?? ''"
                @change="setPosition(n - 1, textOf($event))"
              >
                <option value="">{{ n }} 號位</option>
                <option
                  v-for="person in bench"
                  :key="person.roster_entry_id"
                  :value="person.roster_entry_id"
                >
                  {{ person.jersey_number }}
                </option>
              </select>
            </div>
          </fieldset>
        </UiPopover>
        <span v-if="error || warning" class="entry__word" role="alert">{{ error || warning }}</span>
        <span v-else class="entry__word">{{ team ? '' : '先選是哪一隊接發' }}</span>
        <UiIconButton size="lg" label="上一球" :disabled="!canPrevious || busy" @click="go(-1)"
          ><ChevronLeft :size="22"
        /></UiIconButton>
        <UiButton size="lg" class="entry__next" :loading="busy" @click="confirm"
          >{{ forward }}<ChevronRight v-if="canNext" :size="20" aria-hidden="true"
        /></UiButton>
      </div>
    </template>
  </UiAnimatedModal>
</template>

<style scoped>
.entry {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(320px, 29vw, 400px);
}
.entry__film {
  min-height: 0;
}
.entry__steps {
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  border-left: 1px solid var(--line);
  list-style: none;
}
.entry__steps li {
  border-bottom: 1px solid var(--line);
  box-shadow: inset 4px 0 0 transparent;
  transition: box-shadow var(--t-fast) var(--ease-out);
}
.entry__steps .now {
  background: var(--surface);
  box-shadow: inset 4px 0 0 var(--hit);
}
.entry__steps button {
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.entry__line {
  width: 100%;
  min-height: 76px;
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 0;
  background: none;
  text-align: left;
}
.entry__line > b {
  width: 52px;
  height: 52px;
  display: grid;
  flex: none;
  place-items: center;
  border-radius: var(--r2);
  background: var(--surface-3);
  font-family: var(--figures);
  font-size: var(--text-2xl);
  font-variant-numeric: tabular-nums;
}
.entry__line .known {
  background: var(--kit);
  color: #fff;
}
.entry__line .open {
  color: var(--hit);
}
.entry__line span {
  min-width: 0;
  flex: 1;
  display: grid;
}
.entry__line strong {
  display: flex;
  align-items: center;
  gap: var(--s2);
  font-weight: var(--weight-strong);
}
.entry__line i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--hit);
}
.entry__line small {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry__line em {
  flex: none;
  color: var(--text-2);
  font-size: var(--text-sm);
  font-style: normal;
}
.none .entry__line {
  color: var(--text-2);
}
.entry__ask {
  display: grid;
  gap: var(--s2);
  padding: 0 var(--s4) var(--s3);
}
.people {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
  gap: 6px;
}
.people:empty {
  display: none;
}
.people.near {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.people button {
  min-width: 0;
  min-height: 44px;
  display: grid;
  align-content: center;
  justify-items: center;
  padding: 2px 4px;
  border: 1px solid var(--line-2);
  border-radius: var(--r2);
  background: transparent;
}
.people.near button {
  min-height: 58px;
  background: var(--surface-2);
}
.people b {
  font-family: var(--figures);
  font-size: var(--text-xl);
  line-height: 1.15;
}
.people span {
  max-width: 100%;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.people [aria-pressed='true'] {
  border-color: var(--kit);
  background: var(--kit);
}
.people [aria-pressed='true'] :is(b, span) {
  color: #fff;
}
.entry__answers {
  display: flex;
  gap: 6px;
  padding-top: var(--s2);
}
.others [role='group'] {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.entry__answers button,
.others [role='group'] button {
  min-height: var(--tap);
  padding: 0 var(--s2);
  border: 1px solid var(--line-2);
  border-radius: var(--r2);
  background: transparent;
  font-size: var(--text-md);
}
.entry__answers button {
  min-width: 0;
  flex: 1 1 auto;
}
.entry__answers [aria-pressed='true'],
.others [aria-pressed='true'] {
  border-color: var(--text);
  background: var(--text);
  color: var(--bg);
}
.entry__none {
  min-height: var(--tap);
  justify-self: start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-2) !important;
  font-size: var(--text-sm) !important;
}
.entry button:disabled {
  cursor: default;
  opacity: 0.5;
}
.entry button:focus-visible {
  outline-offset: -2px;
}
.entry__foot {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.entry__word,
.entry__foot > span:first-child {
  min-width: 0;
  flex: 1;
}
.entry__next {
  min-width: 156px;
}
.others {
  width: min(520px, calc(100vw - 48px));
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s3);
  margin: 0;
  padding: 0;
  border: 0;
}
.others [role='group'],
.others .wide {
  grid-column: 1 / -1;
}
.others span {
  width: 100%;
}
.others label {
  display: grid;
  gap: 4px;
}
.others :is(label, span) {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.others button {
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.others :is(input, select) {
  min-width: 0;
  min-height: var(--tap);
  box-sizing: border-box;
  padding: 0 var(--s2);
  border: 1px solid var(--line-2);
  border-radius: var(--r2);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
}
.others select {
  flex: 1;
}
@media (max-width: 760px) {
  .entry {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .entry__film {
    height: calc(56.25vw + 108px);
  }
  .entry__steps {
    border-left: 0;
    border-top: 1px solid var(--line);
  }
  .entry__line {
    min-height: 64px;
  }
  .entry__word:empty {
    display: none;
  }
  .entry__next {
    flex: 1;
  }
}
</style>
