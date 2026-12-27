<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  motionSwitches,
  allowsMotionOption,
  toggleMotion,
  type MotionSwitch,
} from '~/utils/motionSwitches'
import { showsOriginalView } from '~/utils/motionLayers'
import { Check, ChevronDown, Layers, Save } from 'lucide-vue-next'
import { useLocalStorage, useTimeoutFn } from '@vueuse/core'
import type { CoachFrameData } from '~/composables/useCoachPlayback'
import type { ReplayLayers } from '~/composables/useReplayLayers'
import type { MotionOptions } from '~/utils/motionLayers'
import {
  analysisSwitches,
  coachMotion,
  coachProfile,
  coachViews,
  layerProfiles,
  sameProfile,
  savedCoachProfile,
  type CoachLayers,
  type CoachView,
} from '~/utils/coachLayers'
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
const open = ref(false)
const after = { off: '不重播', slow: '放大慢動作', orbit: '3D 環繞' } as const
const groups = ['比賽', '球員', '數據', '分割'] as const
const tab = ref<(typeof groups)[number]>('比賽')
const inspecting = ref(false)
watch([open, tab, () => props.replaying], () => {
  inspecting.value = false
})
watch(inspecting, value => emit('inspect', value))
const saved = useLocalStorage('volley-coach-profile-v1', '', { initOnMounted: true })
const custom = computed(() => {
  try {
    return savedCoachProfile(JSON.parse(saved.value))
  } catch {
    return null
  }
})
const configured = computed(() => coachMotion(motion.value))
const view = computed(() => configured.value.view as CoachView)
const state = computed(() => ({ layers: { ...props.layers, on: true }, motion: configured.value }))
const presets = computed(() => [
  ...layerProfiles.map(name => ({ name, value: coachProfile(name) })),
  ...(custom.value ? [{ name: '我的', value: custom.value }] : []),
])
const active = computed(() => presets.value.findLast(p => sameProfile(state.value, p.value))?.name)
const justSaved = ref(false)
const { start } = useTimeoutFn(
  () => {
    justSaved.value = false
  },
  1800,
  { immediate: false },
)
function save() {
  saved.value = JSON.stringify(state.value)
  justSaved.value = true
  start()
}
function apply(next: CoachLayers) {
  motion.value = { ...next.motion }
  emit('apply', { ...next.layers, on: true })
}
function on(value: boolean) {
  emit('apply', { ...props.layers, on: value })
}

const virtual = computed(() => view.value === 'figure' || view.value === 'window')
const original = computed(() => showsOriginalView(view.value, true, false))
function adjust(edit: Partial<MotionOptions>) {
  apply({ ...state.value, motion: { ...configured.value, ...edit } })
}
function preset(p: CoachLayers) {
  const { angle, zoom, autoOrbit, closeView, view, reprise } = configured.value
  apply({
    layers: p.layers,
    motion: { ...p.motion, angle, zoom, autoOrbit, closeView, view, reprise },
  })
}
function toggleLayer(key: (typeof analysisSwitches)[number][0]) {
  const layers = { ...props.layers, [key]: !props.layers[key] }
  if (key === 'allNames' && layers.allNames) layers.names = true
  if (!layers.names) layers.allNames = false
  apply({ layers, motion: configured.value })
}
function usable(key: MotionSwitch) {
  return allowsMotionOption(configured.value, 'coach', key)
}
</script>
<template>
  <div
    class="layer-picker"
    :class="{ expanded: open && !replaying }"
    @keydown.space.stop
    @keydown.esc="open = false"
  >
    <div class="main">
      <div class="view-mode quick" role="group" aria-label="畫面模式">
        <button
          v-for="(label, key) in coachViews"
          :key="key"
          type="button"
          :disabled="replaying || (!available && key !== 'video')"
          :aria-pressed="!replaying && (layers.on ? view : 'video') === key"
          @click="adjust({ view: key })"
        >
          {{ label }}
        </button>
      </div>
      <div class="after">
        <span>播完後</span>
        <div class="view-mode" role="group" aria-label="播完後">
          <button
            v-for="(label, key) in after"
            :key="key"
            type="button"
            :aria-pressed="(layers.on ? configured.reprise : 'off') === key"
            @click="adjust({ reprise: key })"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="master">
        <button
          class="picker-trigger"
          type="button"
          :disabled="replaying"
          aria-label="AI 圖層"
          :aria-expanded="open"
          @click="open = !open"
        >
          <Layers :size="17" />AI 圖層<ChevronDown
            :size="16"
            :style="{ transform: open ? 'rotate(180deg)' : '' }"
          />
        </button>
        <UiSwitch
          :model-value="available && layers.on"
          :disabled="!available || replaying"
          aria-label="顯示 AI 圖層"
          @update:model-value="on"
        />
      </div>
    </div>
    <div class="tools" v-if="layers.on && view !== 'video' && !replaying">
      <div v-if="view === 'figure'" class="view-mode">
        <button
          type="button"
          :aria-pressed="!configured.closeView"
          @click="adjust({ closeView: false })"
        >
          全場
        </button>
        <button
          type="button"
          :aria-pressed="!!configured.closeView"
          @click="adjust({ closeView: true })"
        >
          球員特寫
        </button>
      </div>
      <button
        type="button"
        :aria-pressed="configured.zoom"
        @click="adjust({ zoom: !configured.zoom })"
      >
        放大
      </button>
      <template v-if="virtual">
        <button
          type="button"
          :aria-pressed="configured.autoOrbit"
          @click="adjust({ autoOrbit: !configured.autoOrbit })"
        >
          自動運鏡
        </button>
        <button
          type="button"
          :aria-pressed="!configured.autoOrbit && configured.angle === 0"
          @click="adjust({ angle: 0, autoOrbit: false })"
        >
          正側面
        </button>
        <label
          >角度<input
            type="range"
            aria-label="環繞角度"
            min="-180"
            max="180"
            :value="configured.angle"
            @input="
              adjust({ angle: ($event.target as HTMLInputElement).valueAsNumber, autoOrbit: false })
            "
          />{{ configured.angle }}°</label
        >
      </template>
    </div>
    <p v-if="repriseNote" role="status">{{ repriseNote }}</p>
    <p v-else-if="!available || hasMotion === false" role="status">
      {{ available ? '這球沒有逐幀動作資料，顯示實拍。' : '這球尚未分析，可以先選圖層。' }}
    </p>
    <section v-if="open && !replaying" class="panel" aria-label="圖層內容">
      <header>
        <div class="profiles" role="group" aria-label="顯示預設">
          <button
            v-for="p in presets"
            :key="p.name"
            type="button"
            :aria-label="'套用' + p.name"
            :aria-pressed="layers.on && active === p.name"
            @click="preset(p.value)"
          >
            {{ p.name }}
          </button>
        </div>
        <button class="save" type="button" @click="save">
          <Save :size="15" />{{ justSaved ? '已儲存' : '存為我的預設' }}
        </button>
        <div class="tabs" role="group" aria-label="圖層分類">
          <button
            v-for="name in groups"
            :key="name"
            type="button"
            :aria-pressed="tab === name"
            @click="tab = name"
          >
            {{ name }}
          </button>
        </div>
      </header>
      <template v-if="tab === '比賽'">
        <div class="options">
          <button
            v-for="[key, label] in analysisSwitches"
            :key="key"
            type="button"
            :disabled="
              (!original && (key !== 'ball' || view === 'follow')) ||
              (key === 'map' && view === 'window')
            "
            :aria-pressed="layers[key]"
            @click="toggleLayer(key)"
          >
            <i><Check v-if="layers[key]" :size="14" :stroke-width="3" /></i>{{ label }}
          </button>
        </div>
        <slot />
      </template>
      <template v-else>
        <div v-if="tab === '球員'" class="scope">
          <template v-if="original"
            ><span>顯示對象</span
            ><button
              type="button"
              :aria-pressed="!configured.everyone"
              @click="adjust({ everyone: false })"
            >
              擊球者</button
            ><button
              type="button"
              :aria-pressed="!!configured.everyone"
              @click="adjust({ everyone: true })"
            >
              全員
            </button></template
          >
          <button
            v-if="usable('smooth')"
            type="button"
            :aria-pressed="configured.smooth"
            @click="adjust({ smooth: !configured.smooth })"
          >
            動作平滑
          </button>
        </div>
        <div class="options">
          <button
            v-for="[key, label] in motionSwitches[tab]"
            :key="key"
            type="button"
            :disabled="!usable(key)"
            :aria-pressed="!!configured[key]"
            @click="adjust(toggleMotion(configured, key))"
          >
            <i><Check v-if="configured[key]" :size="14" :stroke-width="3" /></i>{{ label }}
          </button>
        </div>
      </template>
      <div v-if="tab === '數據'" class="technical">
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
      </div>
      <p v-else-if="view === 'figure' && !configured.closeView && tab === '球員'">
        切到球員特寫可看骨架與地面投影。
      </p>
      <p v-else-if="view === 'window' && tab === '比賽'">同步小窗已取代小球場。</p>
      <p v-else-if="tab === '分割' && original">首次開啟時載入逐幀遮罩。</p>
    </section>
  </div>
</template>
<style scoped>
.main,
.master,
.after,
.picker-trigger,
.view-mode,
.profiles,
.tabs,
.scope,
.tools,
.panel header,
.panel button,
.tools label {
  display: flex;
  align-items: center;
}
.main {
  gap: 8px;
  white-space: nowrap;
  padding-inline: 3px;
  flex: none;
}
button {
  font: inherit;
  color: var(--text-2);
  background: none;
  border: 0;
  cursor: pointer;
  padding: 0;
  justify-content: center;
  border-radius: 7px;
  min-height: 36px;
  white-space: nowrap;
  gap: 6px;
}
button:hover {
  color: var(--text);
  background: rgba(140, 160, 184, 0.13);
}
button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
.picker-trigger {
  min-height: 42px;
  color: var(--text);
  font-weight: 600;
  font-size: var(--text-sm);
  padding: 0 3px;
}
.view-mode,
.profiles {
  background: rgb(0 0 0/0.22);
  padding: 3px;
  border-radius: 9px;
  gap: 2px;
}
.view-mode button,
.profiles button {
  flex: 1;
  padding-inline: 10px;
  font-size: 14px;
  font-weight: 600;
}
.quick {
  margin-right: 6px;
  background: rgb(160 175 190/0.1);
}
.quick button {
  min-height: 31px;
}
button[aria-pressed='true'] {
  background: #384452;
  color: #fff;
}
.panel {
  font-size: 14px;
}
.panel .save {
  font-size: 13px;
  color: #85daba;
  padding: 0 7px;
}
.profiles button[aria-pressed='true'] {
  background: #c0f0db;
  color: #062319;
}
.tabs {
  margin: 9px 0 4px;
  gap: 4px;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  flex: 1;
  min-height: 40px;
  font-weight: 600;
  border-radius: 0;
  border-bottom: 2px solid transparent;
}
.tabs button[aria-pressed='true'] {
  border-color: #72d5ad;
  background: none;
  color: var(--text);
}
.options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 6px;
}
.options button {
  min-height: 40px;
  font-size: 14px;
  padding: 0 6px;
  justify-content: flex-start;
  gap: 8px;
  color: var(--text);
}
.options button[aria-pressed='true'] {
  background: none;
}
.options button:hover {
  background: rgb(170 182 195/0.09);
}
.options i {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  border: 1px solid var(--text-3, var(--text-2));
  border-radius: 5px;
}
.options button[aria-pressed='true'] i {
  background: #81dfb4;
  color: #10241d;
  border-color: transparent;
}
.scope,
.tools {
  gap: 4px;
  padding: 6px 0;
  flex-wrap: wrap;
}
.scope span {
  margin-right: auto;
  color: var(--text-2);
}
.scope button,
.tools button {
  padding: 0 10px;
}
.tools {
  border-top: 1px solid var(--line);
  margin-top: 6px;
  padding-bottom: 0;
}
.tools label {
  width: 100%;
  gap: 10px;
  padding: 4px 6px;
  font-variant-numeric: tabular-nums;
}
.tools input {
  flex: 1;
  min-width: 60px;
  accent-color: #81dfb4;
}
p {
  font-size: 13px;
  color: var(--text-2);
  margin: 8px 4px;
  line-height: 1.5;
}

.layer-picker {
  font-size: 14px;
  padding: 4px 10px;
  container-type: inline-size;
}
.main,
.panel header {
  flex-wrap: wrap;
  gap: 6px 14px;
}
.master {
  margin-left: auto;
  gap: 9px;
}
.after {
  gap: 8px;
  color: var(--text-2);
}
.view-mode {
  background: #ffffff0d;
}
.view-mode button {
  min-height: 34px;
}
button:disabled {
  opacity: 0.42;
  cursor: default;
}
.panel {
  width: 100%;
  max-height: none;
  box-sizing: border-box;
  overflow: visible;
  border-top: 1px solid var(--line);
  padding: 8px 0;
}
.panel header {
  margin: 0;
}
.tabs {
  margin: 0 0 0 auto;
}
.tabs button {
  padding: 0 12px;
}
.options {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-top: 5px;
}
.scope span {
  margin-right: 8px;
}
.tools {
  margin: 4px 0 0;
  padding: 4px 0;
  gap: 7px;
  font-size: 14px;
}
.tools label {
  width: auto;
  flex: 1;
  max-width: 300px;
}
@container (max-width:740px) {
  .main,
  .panel header {
    gap: 5px;
  }
  .view-mode button,
  .profiles button,
  .tabs button {
    padding-inline: 6px;
    font-size: 13px;
  }
  .quick {
    margin: 0;
  }
  .master,
  .after {
    gap: 4px;
  }
}
@container (max-width:620px) {
  .options {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .after {
    order: 3;
    width: 100%;
    justify-content: space-between;
  }
  .after .view-mode {
    flex: 1;
  }
  .tabs {
    width: 100%;
  }
  .options button {
    font-size: 13px;
  }
  .layer-picker .tools label {
    flex-basis: 100%;
  }
}
.technical {
  margin-top: 4px;
  border-top: 1px solid var(--line);
}
.technical button {
  color: var(--text);
  padding-inline: 6px;
  max-width: 100%;
}
.technical button span {
  color: var(--text-2);
  font-size: 13px;
  margin-left: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.measurements {
  display: grid;
  grid-template-columns: 1.3fr 1fr 1fr;
  gap: 8px;
  font-size: 13px;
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
@media (pointer: coarse) {
  button,
  .view-mode button {
    min-height: 40px;
  }
}
</style>
