<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { SlidersHorizontal, Undo2 } from 'lucide-vue-next'
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { CoachFrameData } from '~/composables/replay/useCoachPlayback'
import type { ReplayLayers } from '~/composables/replay/useReplayLayers'
import { useLook } from '~/composables/director/useLook'
import { coachViews, type CoachView } from '~/utils/replay/coachLayers'
import type { MotionOptions } from '~/utils/replay/motionLayers'
import {
  lookReplays,
  OWN,
  replayChoices,
  scenarioNames,
  withReplays,
  type LookName,
  type Replay,
} from '~/utils/director/scenarios'
import LookCards from '../look/LookCards.vue'
import LookDetails from '../look/LookDetails.vue'
import LookDialog from '../look/LookDialog.vue'

/** How the coach sees a rally: scenario, picture and replay in one row, the details behind it. */
const props = defineProps<{
  layers: ReplayLayers
  available: boolean
  replaying?: boolean
  hasMotion?: boolean
  repriseNote?: string
  technical?: CoachFrameData
  /** On a phone: one button among the others; the row of choices is the first page behind it. */
  compact?: boolean
}>()
const motion = defineModel<MotionOptions>('motion', { required: true })
const emit = defineEmits<{ apply: [value: ReplayLayers]; inspect: [open: boolean] }>()
const state = useLook({
  scope: 'coach',
  read: () => ({ layers: props.layers, motion: motion.value }),
  write: value => {
    motion.value = value.motion
    emit('apply', value.layers)
  },
})
const { look, own, active, canUndo } = state
const on = computed(() => look.value.layers.on)

const open = ref(false)
const page = ref('')
/** The replay has settings of its own time; the window makes room for it. */
watch(
  () => props.replaying,
  value => value && (open.value = false),
)
watch(open, () => (page.value = ''))
watch([open, page], () => emit('inspect', open.value && page.value === '數值'))

const row = useTemplateRef<HTMLElement>('row')
const { width } = useElementSize(row)
/** A phone has no room for ten buttons in a row; the same choices are lists there. */
const lists = computed(() => width.value > 0 && width.value < 640)

const scenario = computed({
  get: () => active.value.name as string,
  set: name => state.pick(name as LookName),
})
const names = computed(() =>
  [...scenarioNames, ...(own.value ? [OWN] : [])].map(name => ({ value: name, label: name })),
)
const views = computed(() =>
  Object.entries(coachViews).map(([value, label]) => ({
    value,
    label,
    disabled: props.replaying || (!props.available && value !== 'video'),
  })),
)
/** A choice of a picture or replay also brings the layers back. */
const edit = (value: Partial<typeof look.value>) => {
  const next = { ...look.value, ...value }
  state.edit({ ...next, layers: { ...next.layers, on: true } })
}
const view = computed({
  get: () => (on.value ? look.value.motion.view : 'video') as string,
  set: value => edit({ motion: { ...look.value.motion, view: value as CoachView } }),
})
const replay = computed({
  get: () => ((on.value && lookReplays(look.value, 'coach')[0]) || 'off') as string,
  set: value =>
    edit(
      withReplays(look.value, value === 'off' ? [] : [value as Exclude<Replay, 'off'>], 'coach'),
    ),
})
const note = computed(
  () =>
    props.repriseNote ||
    (!props.available ? '尚未分析' : props.hasMotion === false ? '這球沒有動作資料' : ''),
)
</script>
<template>
  <div class="layer-picker" :class="{ compact }" @keydown.space.stop>
    <div ref="row" class="main" :class="{ lists }">
      <template v-if="compact" />
      <template v-else-if="lists">
        <UiSelect v-model="scenario" :options="names" aria-label="情境" />
        <UiSelect v-model="view" :options="views" aria-label="畫面" />
        <UiSelect v-model="replay" :options="replayChoices" aria-label="播完後" />
      </template>
      <template v-else>
        <LookCards dense :state="state" :disabled="replaying" />
        <UiTabs v-model="view" as="filter" :options="views" aria-label="畫面" />
        <UiTabs v-model="replay" as="filter" :options="replayChoices" aria-label="播完後" />
      </template>
      <button
        class="picker-trigger"
        type="button"
        :aria-label="compact ? '畫面設定' : '進階'"
        :disabled="replaying"
        :aria-expanded="open"
        @click="open = !open"
      >
        <SlidersHorizontal :size="compact ? 19 : 17" /><span v-if="!compact">進階</span>
      </button>
    </div>
    <p v-if="note && !compact" role="status">{{ note }}</p>
    <LookDialog
      v-model:open="open"
      :title="compact ? '畫面設定' : '進階'"
      :phone="compact || lists"
    >
      <LookDetails :state="state" tabbed @page="page = $event">
        <template v-if="compact" #scene>
          <div class="scene">
            <LookCards :state="state" :disabled="replaying" />
            <span>影片</span>
            <UiTabs v-model="view" as="filter" fill :options="views" aria-label="畫面" />
            <span>播完後</span>
            <UiTabs
              v-model="replay"
              as="filter"
              fill
              :options="replayChoices"
              aria-label="播完後"
            />
            <p v-if="note" role="status">{{ note }}</p>
            <slot name="scene" />
          </div>
        </template>
        <slot />
        <template v-if="available" #data>
          <p v-if="technical" class="who">{{ technical.player }}，影格 {{ technical.index }}</p>
          <div v-if="technical" class="measurements">
            <table aria-label="場地座標，公尺">
              <thead>
                <tr>
                  <th scope="col">位置（公尺）</th>
                  <th scope="col">長向 X</th>
                  <th scope="col">寬向 Y</th>
                  <th scope="col">高度 Z</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">球員投影</th>
                  <td v-for="(n, i) in technical.ground" :key="i">{{ n }}</td>
                </tr>
                <tr>
                  <th scope="row">球（Mono）</th>
                  <td v-for="(n, i) in technical.ball" :key="i">{{ n }}</td>
                </tr>
              </tbody>
            </table>
            <table aria-label="關節高度，公尺">
              <thead>
                <tr>
                  <th scope="col">高度（公尺）</th>
                  <th scope="col">左</th>
                  <th scope="col">右</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">手腕</th>
                  <td v-for="(n, i) in technical.wrists" :key="i">{{ n }}</td>
                </tr>
                <tr>
                  <th scope="row">腳踝</th>
                  <td v-for="(n, i) in technical.ankles" :key="i">{{ n }}</td>
                </tr>
              </tbody>
            </table>
            <table aria-label="球員追蹤和動作">
              <tbody>
                <tr>
                  <th scope="row">追蹤編號</th>
                  <td>{{ technical.track ?? '—' }}</td>
                </tr>
                <tr>
                  <th scope="row">來源編號</th>
                  <td>{{ technical.source ?? '—' }}</td>
                </tr>
                <tr>
                  <th scope="row">動作機率</th>
                  <td>{{ technical.action }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else>{{ hasMotion === false ? '這球沒有動作資料' : '還沒收到動作資料' }}</p>
        </template>
      </LookDetails>
      <template #footer>
        <button type="button" class="picker-action" @click="state.saveOwn()">存成{{ OWN }}</button>
        <button type="button" class="picker-action" :disabled="!canUndo" @click="state.undo()">
          <Undo2 :size="16" />復原
        </button>
      </template>
    </LookDialog>
  </div>
</template>
<style scoped>
.layer-picker {
  container-type: inline-size;
  padding: 4px 10px;
  font-size: var(--text-sm);
}
.layer-picker.compact {
  container-type: normal;
  flex: none;
  padding: 0;
}
.compact .picker-trigger {
  width: var(--tap);
  min-height: var(--tap);
  padding: 0;
}
.scene {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--s2) var(--s3);
}
.scene > :not(span, .ui-tabs) {
  grid-column: 1 / -1;
}
.scene > span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
.main {
  display: flex;
  align-items: center;
  gap: 6px 14px;
}
.main.lists {
  gap: 6px;
}
.main.lists > :not(.picker-trigger) {
  flex: 1;
}
.main :deep(.ui-tabs__trigger) {
  min-width: 40px;
  min-height: 34px;
  padding: 0 11px;
  font-size: var(--text-sm);
}
.main > :deep(.ui-tabs) {
  flex: none;
}
.picker-trigger,
.picker-action {
  min-height: 40px;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 11px;
  border: 0;
  border-radius: var(--r2);
  background: none;
  color: var(--text);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.picker-trigger {
  margin-left: auto;
}
.picker-trigger[aria-expanded='true'] {
  background: var(--chosen);
}
.picker-trigger:hover:not(:disabled) {
  background: var(--surface-2);
}
.picker-trigger:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
button:disabled {
  opacity: 0.42;
  cursor: default;
}
p {
  margin: 4px;
  color: var(--text-2);
  line-height: 1.5;
}
.measurements {
  display: grid;
  gap: 8px;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.measurements table {
  border-collapse: collapse;
  background: #ffffff08;
}
.measurements td,
.measurements th {
  text-align: right;
  padding: 5px 6px;
}
.measurements th {
  color: var(--text-2);
  font-weight: 500;
}
.measurements th:first-child {
  text-align: left;
}
.measurements tr + tr,
.measurements thead + tbody {
  border-top: 1px solid var(--line);
}
@media (pointer: coarse) {
  .picker-trigger,
  .main :deep(.ui-tabs__trigger) {
    min-height: 44px;
  }
}
@container (max-width: 400px) {
  .picker-trigger span {
    display: none;
  }
}
</style>
