<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { ChevronDown, SlidersHorizontal, Undo2 } from 'lucide-vue-next'
import { computed, ref, useTemplateRef, watch } from 'vue'
import type { CoachFrameData } from '~/composables/useCoachPlayback'
import type { ReplayLayers } from '~/composables/useReplayLayers'
import { useLook } from '~/composables/useLook'
import { coachViews, type CoachView } from '~/utils/coachLayers'
import type { MotionOptions } from '~/utils/motionLayers'
import {
  lookReplay,
  OWN,
  replayChoices,
  scenarioNames,
  withReplay,
  type LookName,
  type Replay,
} from '~/utils/scenarios'
import LookCards from './look/LookCards.vue'
import LookDetails from './look/LookDetails.vue'

/** How the coach sees a rally: scenario, picture and replay in one row, the details behind it. */
const props = defineProps<{
  layers: ReplayLayers
  available: boolean
  replaying?: boolean
  hasMotion?: boolean
  repriseNote?: string
  technical?: CoachFrameData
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
const inspecting = ref(false)
watch([open, () => props.replaying], () => (inspecting.value = false))
watch(inspecting, value => emit('inspect', value))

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
  get: () => (on.value ? lookReplay(look.value, 'coach') : 'off') as string,
  set: value => edit(withReplay(look.value, value as Replay, 'coach')),
})
const note = computed(
  () =>
    props.repriseNote ||
    (!props.available ? '尚未分析' : props.hasMotion === false ? '這球沒有動作資料' : ''),
)
</script>
<template>
  <div class="layer-picker" @keydown.space.stop @keydown.esc="open = false">
    <div ref="row" class="main" :class="{ lists }">
      <template v-if="lists">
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
        aria-label="進階"
        :disabled="replaying"
        :aria-expanded="open"
        @click="open = !open"
      >
        <SlidersHorizontal :size="17" /><span>進階</span>
      </button>
    </div>
    <p v-if="note" role="status">{{ note }}</p>
    <Transition name="panel">
      <section v-if="open && !replaying" class="panel" aria-label="進階">
        <LookDetails :state="state">
          <section class="technical" aria-label="技術資料">
            <button
              type="button"
              :aria-expanded="inspecting"
              :disabled="!available"
              @click="inspecting = !inspecting"
            >
              <ChevronDown :size="15" :style="{ transform: inspecting ? 'rotate(180deg)' : '' }" />
              技術資料
              <span v-if="inspecting && technical"
                >{{ technical.player }} · 影格 {{ technical.index }}</span
              >
            </button>
            <div v-if="inspecting && technical" class="measurements">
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
            <p v-else-if="inspecting && hasMotion !== false">
              {{ hasMotion ? '這一幀沒有動作資料' : '尚未收到動作資料' }}
            </p>
          </section>
          <slot />
        </LookDetails>
        <footer>
          <button type="button" @click="state.saveOwn()">存成{{ OWN }}</button>
          <button type="button" :disabled="!canUndo" @click="state.undo()">
            <Undo2 :size="16" />復原
          </button>
        </footer>
      </section>
    </Transition>
  </div>
</template>
<style scoped>
.layer-picker {
  container-type: inline-size;
  padding: 4px 10px;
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
.technical > button,
footer button {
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
:is(.picker-trigger, .technical > button, footer button):hover:not(:disabled) {
  background: var(--surface-2);
}
:is(.picker-trigger, .technical > button, footer button):focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
button:disabled {
  opacity: 0.42;
  cursor: default;
}
.panel {
  margin-top: 6px;
  padding: var(--s3) 0;
  border-top: 1px solid var(--line);
}
footer {
  display: flex;
  gap: 4px;
  margin-top: var(--s2);
}
p {
  margin: 4px;
  color: var(--text-2);
  line-height: 1.5;
}
.technical > button {
  max-width: 100%;
  padding-inline: 7px;
}
.technical > button span {
  overflow: hidden;
  margin-left: 6px;
  color: var(--text-2);
  text-overflow: ellipsis;
}
.measurements {
  display: grid;
  grid-template-columns: 1.3fr 1fr 1fr;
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
@container (max-width: 720px) {
  .measurements {
    grid-template-columns: 1fr;
  }
}
.panel-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.panel-leave-active {
  transition: opacity var(--t-fast) var(--ease-in);
}
.panel-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.panel-leave-to {
  opacity: 0;
}
@media (pointer: coarse) {
  .picker-trigger,
  .technical > button,
  footer button,
  .main :deep(.ui-tabs__trigger) {
    min-height: 44px;
  }
}
@container (max-width: 400px) {
  .picker-trigger span {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .panel-enter-active {
    transition: opacity var(--t-fast);
  }
}
</style>
