<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { scoutingRows, type ScoutNote, type ScoutRow } from '~/utils/scouting'
import { actorFields, clockText, scoutLabels } from '~/utils/scoutDisplay'
import { rallyClipUrl } from '~/utils/stagePresentation'

const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  row: ScoutRow
  stored: ScoutNote
  version: number
  editable: boolean
  busy: boolean
  error: string
  canNext: boolean
}>()
const emit = defineEmits<{
  close: []
  save: [team: string, note: ScoutNote, version: number, next: boolean]
}>()
// Keep an edit tied to the version the scout actually opened, even if somebody else saves first.
const version = props.version
const saved = props.stored
const changes = ref<ScoutNote>({ ...saved })
const dirty = computed(() => JSON.stringify(changes.value) !== JSON.stringify(saved))
const team = computed(() => changes.value.teamId ?? props.row.teamId)
const row = computed(
  () =>
    scoutingRows(props.analytics, { [props.row.rallyId]: changes.value }, props.match).find(
      r => r.rallyId === props.row.rallyId,
    ) ?? props.row,
)
const roster = computed(() =>
  props.analytics.players
    .filter(p => p.team_id === team.value)
    .toSorted((a, b) => a.jersey_number.localeCompare(b.jersey_number, 'zh', { numeric: true })),
)
const rally = props.match.rallies.find(r => r.id === props.row.rallyId)
const clip = rally && rallyClipUrl(rally)
const video = useTemplateRef<HTMLVideoElement>('video')
const moments = computed(
  () =>
    [
      ['接發', row.value.seconds],
      ['舉球', row.value.setterSeconds],
      ['攻擊', row.value.attackSeconds],
    ] as const,
)
const warning = ref('')
const confirming = ref<'reset' | 'leave' | null>(null)
function seek(at: number | null) {
  const v = video.value
  if (!v || at == null) return
  v.currentTime = Math.max(0, at - 0.65)
}
function changeTeam(id: string) {
  if (id === team.value) return
  changes.value = { teamId: id }
  warning.value = '已切換接發隊，請重新選擇隊員與動作。'
}
function close() {
  if (props.busy) return
  if (dirty.value) confirming.value = 'leave'
  else emit('close')
}
function save(next = false) {
  if (!team.value || props.busy) return
  const note = { ...changes.value }
  if (note.hasReception === false) {
    for (const k of [
      'receiverId',
      'quality',
      'hasSet',
      'setterId',
      'targetId',
      'organization',
      'hasAttack',
      'attackerId',
      'attackPosition',
      'attackType',
      'landing',
      'result',
    ] as const)
      delete note[k]
  }
  if (note.hasSet === false) {
    delete note.setterId
    delete note.targetId
    delete note.organization
  }
  if (note.hasAttack === false) {
    for (const k of ['attackerId', 'attackPosition', 'attackType', 'landing', 'result'] as const)
      delete note[k]
  }
  if (note.targetId && note.targetId === row.value.setterId) {
    warning.value = '實際舉球者和傳球對象相同，請確認球員或選未知。'
    return
  }
  const ids = note.lineup?.filter(Boolean) ?? []
  if (new Set(ids).size !== ids.length) {
    warning.value = '同一位球員不能佔兩個位置。'
    return
  }
  emit('save', team.value, note, version, next)
}
const stages = ['hasReception', 'hasSet', 'hasAttack'] as const
const sections = [
  { step: 'hasReception', actors: ['receiverId'], text: ['quality', 'receiveType'] },
  { step: 'hasSet', actors: ['setterId', 'targetId'], text: [] },
  {
    step: 'hasAttack',
    actors: ['attackerId'],
    text: ['attackPosition', 'attackType', 'landing', 'result'],
  },
] as const
function setStage(key: (typeof stages)[number], v: string) {
  changes.value[key] = v === '' ? null : v === 'yes'
  if (!v) {
    const related = sections.find(section => section.step === key)
    for (const k of related?.actors ?? []) changes.value[k] = null
    if (key === 'hasSet') changes.value.organization = null
  }
}
function setActor(k: (typeof actorFields)[number], id: string) {
  if (k === 'setterId' && id && changes.value.targetId === id) changes.value.targetId = null
  changes.value[k] = id || null
  warning.value = ''
  if (id)
    changes.value[
      k === 'receiverId' ? 'hasReception' : k === 'attackerId' ? 'hasAttack' : 'hasSet'
    ] = true
}
function setPosition(index: number, id: string) {
  const lineup = [...row.value.lineup]
  lineup[index] = id || null
  changes.value.lineup = lineup
}
function acceptPeople() {
  for (const k of actorFields) if (row.value[k]) changes.value[k] = row.value[k]
  if (team.value) changes.value.teamId = team.value
}
const estimated = computed(() =>
  actorFields.some(k => row.value[k] && row.value.sources[k] === 'machine'),
)
const value = (e: Event) => (e.target as HTMLInputElement).value
</script>
<template>
  <UiAnimatedModal
    open
    width="wide"
    height="tall"
    :title="'第 ' + row.setNumber + ' 局 · 第 ' + row.ordinal + ' 球'"
    description="第一波接發與進攻"
    @close="close"
  >
    <div class="record">
      <div class="review">
        <video
          v-if="clip"
          ref="video"
          :src="clip"
          playsinline
          controls
          preload="metadata"
          @loadedmetadata="seek(row.seconds)"
        />
        <span v-else>這一球沒有可播放的片段</span>
        <div class="jump">
          <template v-for="[name, at] in moments" :key="name"
            ><button v-if="at != null" type="button" @click="seek(at)">
              {{ name }} {{ clockText(at) }}
            </button></template
          >
        </div>
        <p v-if="estimated">標有「推測」的球員由擊球順序和名單配對。請對照影片，尤其是傳球對象。</p>
        <UiButton v-if="editable && estimated" variant="secondary" @click="acceptPeople"
          >確認畫面上的球員</UiButton
        >
        <p v-if="!editable">這個帳號可以查看紀錄。</p>
      </div>
      <fieldset :disabled="!editable || busy">
        <label class="team"
          >接發隊
          <select :value="team ?? ''" @change="changeTeam(value($event))">
            <option value="" disabled>選擇隊伍</option>
            <option v-for="t in match.teams" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>
        <template v-if="team">
          <template v-for="{ step, actors, text } in sections" :key="step">
            <section v-if="step === 'hasReception' || row.hasReception !== false">
              <label class="stage"
                >{{ scoutLabels[step] }}
                <select
                  :value="row[step] == null ? '' : row[step] ? 'yes' : 'no'"
                  @change="setStage(step, value($event))"
                >
                  <option value="">未知</option>
                  <option value="yes">有{{ scoutLabels[step] }}</option>
                  <option value="no">未形成</option>
                </select>
              </label>
              <label v-if="step === 'hasSet' && row.hasSet !== false"
                >組織方式
                <select
                  :value="row.organization ?? ''"
                  @change="
                    changes.organization = (value($event) || null) as ScoutRow['organization']
                  "
                >
                  <option value="">未知</option>
                  <option value="normal">正常</option>
                  <option value="repair">修正</option>
                </select>
              </label>
              <template v-if="row[step] !== false">
                <label v-for="k in actors" :key="k"
                  ><span
                    >{{ scoutLabels[k] }}
                    <small v-if="row.sources[k] === 'machine'">推測</small></span
                  >
                  <select
                    :aria-label="scoutLabels[k]"
                    :value="row[k] ?? ''"
                    @change="setActor(k, value($event))"
                  >
                    <option value="">未知</option>
                    <option
                      v-for="p in roster"
                      :disabled="k === 'targetId' && row.setterId === p.roster_entry_id"
                      :key="p.roster_entry_id"
                      :value="p.roster_entry_id"
                    >
                      {{ p.jersey_number }} {{ p.name }}
                    </option>
                  </select>
                </label>
              </template>
              <template v-for="k in text" :key="k"
                ><label v-if="row[step] !== false || k === 'receiveType'"
                  >{{ scoutLabels[k] }}
                  <input
                    maxlength="100"
                    :value="row[k] ?? ''"
                    :placeholder="k === 'result' ? '只記這次攻擊' : '未判定'"
                    @input="changes[k] = value($event) || null"
                  /> </label
              ></template>
            </section>
            <section v-if="step === 'hasReception'">
              <label v-for="k in ['rotation', 'occurrence'] as const" :key="k"
                >{{ scoutLabels[k] }}
                <input
                  maxlength="100"
                  :value="row[k] ?? ''"
                  placeholder="未記錄"
                  @input="changes[k] = value($event) || null"
                />
              </label>
              <details class="team">
                <summary>場上六人 · 已填 {{ row.lineup.filter(Boolean).length }} / 6</summary>
                <div class="lineup">
                  <label v-for="n in 6" :key="n"
                    >位置 {{ n }}
                    <select
                      :value="row.lineup[n - 1] ?? ''"
                      @change="setPosition(n - 1, value($event))"
                    >
                      <option value="">未知</option>
                      <option
                        v-for="p in roster"
                        :key="p.roster_entry_id"
                        :value="p.roster_entry_id"
                      >
                        {{ p.jersey_number }} {{ p.name }}
                      </option>
                    </select>
                  </label>
                </div>
              </details>
            </section>
          </template>
          <section>
            <label class="team"
              >規則版本<input
                maxlength="100"
                :value="row.ruleVersion ?? ''"
                placeholder="尚未指定"
                @input="changes.ruleVersion = value($event) || null"
            /></label>
            <label class="team"
              >備註<textarea
                rows="2"
                maxlength="1000"
                :value="row.notes ?? ''"
                @input="changes.notes = value($event) || null"
              />
            </label>
          </section>
        </template>
      </fieldset>
    </div>
    <template #footer>
      <div v-if="confirming" class="actions">
        <span>{{ confirming === 'reset' ? '清除這球的人工情蒐？' : '放棄尚未儲存的修改？' }}</span>
        <UiButton variant="secondary" @click="confirming = null">取消</UiButton>
        <UiButton
          variant="danger"
          @click="
            confirming === 'reset' && team ? emit('save', team, {}, version, false) : emit('close')
          "
          >確定</UiButton
        >
      </div>
      <div v-else class="actions">
        <span v-if="error || warning" role="alert">{{ error || warning }}</span>
        <UiButton
          v-else-if="editable && Object.keys(saved).length"
          variant="ghost"
          @click="confirming = 'reset'"
          >清除人工紀錄</UiButton
        >
        <UiButton v-if="!editable" @click="close">關閉</UiButton>
        <template v-else>
          <UiButton
            v-if="canNext"
            variant="secondary"
            :disabled="busy || !team || !dirty"
            @click="save(true)"
            >存好看下一球</UiButton
          >
          <UiButton :disabled="busy || !team || !dirty" @click="save()">{{
            busy ? '儲存中…' : '儲存'
          }}</UiButton>
        </template>
      </div>
    </template>
  </UiAnimatedModal>
</template>
<style scoped>
.record {
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  align-items: start;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 24px;
  padding: 18px;
  font-size: var(--text-sm);
}
.review {
  align-self: start;
  position: sticky;
  top: 0;
  background: var(--dialog-bg);
  padding-bottom: 8px;
}
video {
  width: 100%;
  aspect-ratio: 16/9;
  background: black;
  display: block;
  border-radius: 8px;
}
.jump,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.jump {
  margin-top: 10px;
}
.actions {
  width: 100%;
  justify-content: flex-end;
}
.actions span {
  flex: 1;
  min-width: 180px;
}
.jump button,
select,
input,
textarea {
  border: 1px solid var(--line-2);
  border-radius: 7px;
  font: inherit;
  background: var(--surface-2);
  color: var(--text);
  min-height: 40px;
  padding: 7px 9px;
  min-width: 0;
  max-width: 100%;
}
select,
summary,
.jump button {
  cursor: pointer;
}
input,
select,
textarea {
  width: 100%;
  box-sizing: border-box;
}
fieldset {
  min-width: 0;
  border: 0;
  margin: 0;
  padding: 0;
}
label {
  display: grid;
  font-weight: 500;
  gap: 5px;
  min-width: 0;
}
p,
summary {
  color: var(--text-2);
  line-height: 1.6;
  margin: 10px 0;
}
small {
  color: var(--warn);
  font-weight: 500;
}
section,
.lineup {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}
section {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.stage {
  font-weight: 700;
}
.team {
  grid-column: 1/-1;
}
@media (max-width: 740px) {
  .record {
    grid-template-columns: 1fr;
    padding: 10px;
    gap: 10px;
  }
  .review {
    position: static;
  }
  .jump button {
    font-size: 12px;
    flex: 1;
    padding-inline: 4px;
  }
}
</style>
