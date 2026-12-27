<script setup lang="ts">
import { Check, CircleHelp } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useMotionSettings } from '~/composables/useMotionSettings'
import { useAiLayers } from '~/composables/useAiLayers'
import {
  applyMotionPreset,
  selectedMotionPreset,
  motionPresets,
  type MotionPreset,
  type MotionScope,
} from '~/utils/motionLayers'
import {
  motionDetailSettings,
  motionSwitches,
  allowsMotionOption,
  toggleMotion,
  type MotionSwitch,
} from '~/utils/motionSwitches'
const props = defineProps<{ scope: MotionScope }>()
const emit = defineEmits<{ activate: [] }>()
const opts = useMotionSettings(props.scope)
// Help is local to this controls instance. Reading it must never change the programme.
const explaining = ref(false)
const stageOn = props.scope === 'stage' ? useAiLayers().on : null
const selected = computed(() => {
  const current = selectedMotionPreset(opts.value)
  return props.scope === 'annotation' && current === '對外' ? undefined : current
})
const original = computed(() => opts.value.view === 'video' || opts.value.view === 'window')
const presetNotes = computed(
  () =>
    ({
      關閉: '不加動作標記',
      對外: '球況、擊球員離地高度',
      教練: '擊球員骨架、腳下位置',
      技術: (original.value ? '全員' : '擊球員') + '骨架、腳下位置、動作與球況',
    }) satisfies Record<MotionPreset, string>,
)
const first = computed(() => {
  const o = opts.value
  const label = {
    video: '原片',
    follow: '跟拍',
    figure: '3D 虛擬球員',
    split: '3D 虛擬球員',
    window: '3D 小窗',
  }[o.view]
  return label + (o.view !== 'video' && o.zoom ? '放大' : '')
})
const second = computed(() => {
  const o = opts.value
  if (!o.autoHighlight) return '不加播'
  return '放大 ' + o.rate + '×' + (o.orbitHighlight === false ? '' : ' · 可用時 3D 環繞')
})
function activate() {
  if (stageOn?.value !== false) emit('activate')
}
const notes = {
  motionBoxes: '用方框標出每一幀偵測到的人。',
  skeleton: '連起肩、肘、手腕和腿，方便看出手姿勢。',
  projection: '用圓圈標出球員正下方，跳起時也能看出場上位置。',
  info: '一起顯示擊球動作、離地高度與球況。有辨識到才會標示。',
  smooth: '用前後幾幀減少骨架和位置的抖動，播放速度不變。',
  everyone: '把已開啟的骨架、位置和輪廓也畫在其他球員身上。',
  zoom: '拉近鏡頭，方便看擊球員的動作。',
  action: '在有辨識到的擊球員旁標出托球、扣球等動作。',
  body: '沒有更細的動作時，顯示起跳或倒地等姿勢。',
  lift: '跳起時顯示估計離地幾公分。',
  group: '顯示哪一隊正在發球、接球或進攻。',
  phase: '標出球正處於發球、傳球或攻擊等階段。',
  ballHeight: '用公尺顯示球離地面的估計高度。',
  masks: '沿著球員可見的身體邊緣上色。',
  parts: '用不同顏色區分身體部位，同時開啟球員輪廓。',
  maskCourt: '沿著辨識出的球場範圍畫線。',
  maskNet: '用淡色標出球網覆蓋的區域。',
  maskBall: '沿著畫面中的球畫出外框。',
} satisfies Record<MotionSwitch | 'info', string>
const allMasksNote = '一起標出球員、球、球網和場地。可在下方分開調整。'
const options = [
  { value: 'video', label: '原片' },
  { value: 'follow', label: '跟拍' },
  { value: 'figure', label: '虛擬球員' },
] as const
const presetKeys = Object.keys(motionPresets) as MotionPreset[]
function preset(name: MotionPreset) {
  opts.value = {
    ...applyMotionPreset(opts.value, name),
    orbitHighlight: opts.value.orbitHighlight !== false,
  }
  if (name !== '關閉') activate()
}
const switches = [
  ['skeleton', '骨架連線'],
  ['projection', '腳下位置'],
  ['info', '動作與球況'],
  ['everyone', '標記全員'],
  ['masks', '全部輪廓'],
] as const
function changeView(view: (typeof options)[number]['value']) {
  opts.value.view = view
  activate()
}
function toggle(key: (typeof switches)[number][0] | 'zoom' | 'smooth') {
  if (key === 'info') {
    const next = { ...opts.value, info: allInfo.value !== true }
    for (const field of infoFields) next[field] = false
    next.confidence = false
    opts.value = next
  } else if (key === 'masks') {
    const next = allMasks.value !== true
    opts.value = {
      ...opts.value,
      masks: next,
      maskBall: next,
      maskNet: next,
      maskCourt: next,
      individualMasks: true,
      parts: next && opts.value.parts,
    }
  } else opts.value = toggleMotion(opts.value, key)
  activate()
}
const details = computed(() => motionDetailSettings(opts.value, props.scope))
const infoFields = ['action', 'body', 'lift', 'phase', 'group', 'ballHeight'] as const
const allInfo = computed(() => {
  const count = infoFields.filter(key => details.value[key]).length
  return count === infoFields.length ? true : count === 0 ? false : 'mixed'
})
const allMasks = computed(() => {
  const { masks, maskBall, maskNet, maskCourt } = details.value
  const count = [masks, maskBall, maskNet, maskCourt].filter(Boolean).length
  return count === 4 ? true : count === 0 ? false : 'mixed'
})
const groups = computed(() =>
  Object.entries(motionSwitches)
    .map(([name, items]) => ({
      name,
      items: items.filter(
        ([key]) =>
          (key === 'masks' || !switches.some(([k]) => k === key)) &&
          allowsMotionOption(opts.value, props.scope, key),
      ),
    }))
    .filter(group => group.items.length > 0),
)
const guide = computed(() => {
  if (!original.value) return '切回「原片」可標記全員、顯示輪廓。'
  if (opts.value.everyone) return '全員共用已開啟的圖層，動作文字只標擊球員。'
  return '預設只標擊球員。開啟「標記全員」可一起看其他球員。'
})
function detail(key: MotionSwitch) {
  opts.value = toggleMotion(details.value, key)
  activate()
}
</script>
<template>
  <section class="motion-controls" :class="{ explaining }" aria-label="球員動作">
    <div class="setup">
      <div class="motion-line heading">
        <strong>動作標記{{ !selected ? ' · 自訂' : '' }}</strong>
        <button
          type="button"
          class="explain"
          :aria-expanded="explaining"
          @click="explaining = !explaining"
        >
          <CircleHelp :size="16" aria-hidden="true" />
          {{ explaining ? '收起說明' : '看說明' }}
        </button>
      </div>
      <div v-if="stageOn === false" class="motion-line disabled">
        <strong>AI 圖層已關閉</strong>
        <button type="button" @click="emit('activate')">開啟 AI 圖層</button>
      </div>
      <div class="presets" role="group" aria-label="快速套用">
        <button
          v-for="name in presetKeys.filter(key => scope !== 'annotation' || key !== '對外')"
          :key="name"
          type="button"
          :aria-label="'套用' + name"
          :aria-description="presetNotes[name]"
          :aria-pressed="selected === name"
          @click="preset(name)"
        >
          <b>{{ name }}</b>
          <span
            ><span v-for="(part, i) in presetNotes[name].match(/[^、]+、?/g) ?? []" :key="i">{{
              part
            }}</span></span
          >
          <Check v-if="selected === name" :size="16" aria-hidden="true" />
        </button>
      </div>
    </div>
    <div v-if="scope === 'coach'" class="motion-line">
      <button
        v-for="o in options"
        :key="o.value"
        type="button"
        :aria-pressed="opts.view === o.value || (opts.view === 'split' && o.value === 'figure')"
        @click="changeView(o.value)"
      >
        {{ o.label }}
      </button>
    </div>
    <div v-if="scope === 'stage'" class="playback" aria-label="播放方式">
      <strong>{{ stageOn === false ? '開啟後的播放方式' : '播放方式不變' }}</strong>
      <div>
        <span>第一次</span><b>{{ first }}</b>
      </div>
      <div>
        <span>第二次</span><b>{{ second }}</b>
      </div>
    </div>
    <p v-if="explaining" class="guide">{{ guide }}</p>
    <div class="motion-line choices" role="group" aria-label="動作圖層">
      <template v-for="[key, label] in switches" :key="key">
        <button
          v-if="key === 'info' || allowsMotionOption(opts, scope, key)"
          type="button"
          :aria-label="label"
          :aria-description="key === 'masks' ? allMasksNote : notes[key]"
          :aria-pressed="key === 'masks' ? allMasks : key === 'info' ? allInfo : opts[key]"
          @click="toggle(key)"
        >
          {{ label }}
          <small v-if="explaining">{{ key === 'masks' ? allMasksNote : notes[key] }}</small>
        </button>
      </template>
    </div>
    <details class="details">
      <summary>逐項調整</summary>
      <div
        class="motion-line choices"
        v-for="{ name, items } in groups"
        :key="name"
        role="group"
        :aria-label="name"
      >
        <span>{{ name }}</span>
        <button
          v-for="[key, label] in items"
          :key="key"
          type="button"
          :aria-label="label"
          :aria-description="notes[key]"
          :aria-pressed="!!details[key]"
          @click="detail(key)"
        >
          {{ label }}
          <small v-if="explaining">{{ notes[key] }}</small>
        </button>
      </div>
    </details>
    <div class="motion-line choices camera" role="group" aria-label="畫面調整">
      <span>畫面調整</span>
      <button
        v-if="allowsMotionOption(opts, scope, 'smooth')"
        type="button"
        aria-label="減少抖動"
        :aria-description="notes.smooth"
        :aria-pressed="opts.smooth"
        @click="toggle('smooth')"
      >
        減少抖動 <small v-if="explaining">{{ notes.smooth }}</small>
      </button>
      <button
        v-if="allowsMotionOption(opts, scope, 'zoom')"
        type="button"
        aria-label="放大球員"
        :aria-description="notes.zoom"
        :aria-pressed="opts.zoom"
        @click="toggle('zoom')"
      >
        放大球員 <small v-if="explaining">{{ notes.zoom }}</small>
      </button>
    </div>
    <div v-if="opts.view === 'figure' || opts.view === 'split'" class="motion-line">
      <button type="button" @click="opts.angle = 0">正側面</button>
      <input
        v-model.number="opts.angle"
        aria-label="環繞角度"
        type="range"
        min="-180"
        max="180"
        step="1"
      />
      <span>{{ opts.angle }}°</span>
    </div>
    <div v-if="scope === 'coach'" class="motion-line">
      <button
        type="button"
        :aria-pressed="opts.autoHighlight"
        @click="opts.autoHighlight = !opts.autoHighlight"
      >
        自動精華
      </button>
      <span>單球播完，再看關鍵一擊</span>
    </div>
  </section>
</template>
<style scoped>
.details summary {
  cursor: pointer;
  color: var(--text-2);
  padding-block: 6px;
}
.details .motion-line {
  margin: 6px 0;
}

.motion-controls {
  container-type: inline-size;
  display: grid;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  font-size: var(--text-sm);
  border-top: 1px solid var(--line);
  padding-top: var(--s2);
}
.motion-line {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.setup {
  gap: 6px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.presets {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
}
.presets button {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 16px;
  gap: 8px;
  align-items: center;
  text-align: left;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r2);
  padding: 7px 9px;
  min-height: var(--tap);
  font: inherit;
  line-height: 1.4;
  cursor: pointer;
}
.presets button > span {
  text-wrap: balance;
}
.presets span span {
  display: inline-block;
}
.presets span,
.playback span {
  color: var(--text-2);
}
.presets button:hover {
  border-color: var(--line-2);
}
.presets button[aria-pressed='true'] {
  background: var(--chosen);
  border-color: var(--text-2);
}
.presets button[aria-pressed='true'] span {
  color: inherit;
}
.presets b {
  font-weight: var(--weight-strong);
}
.disabled,
.playback div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.playback {
  display: grid;
  gap: 3px;
  line-height: 1.5;
  padding: 6px 0 10px;
  border-bottom: 1px solid var(--line);
}
.playback span {
  flex: none;
}
.playback b {
  font-weight: var(--weight);
  text-align: right;
}
.heading {
  flex: 1;
  min-width: fit-content;
  justify-content: space-between;
}
.motion-line .explain {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.guide,
.choices small {
  font-size: max(13px, var(--text-xs));
  font-weight: 400;
  line-height: 1.5;
}
.guide {
  color: var(--text-2);
  margin: 2px 0 0;
}
.explaining .choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr));
  align-items: stretch;
}
.explaining .choices > span {
  grid-column: 1 / -1;
}
.explaining .choices button {
  text-align: left;
  display: flex;
  flex-direction: column;
  align-items: start;
  font-weight: 600;
  gap: 3px;
  padding: 8px 10px;
}
.choices button[aria-pressed='mixed'] {
  border-style: dashed;
}
.choices button[aria-pressed='mixed']::after {
  content: '（部分）';
  font-size: var(--text-xs);
}
.motion-line button {
  color: var(--text-2);
  font: inherit;
  line-height: 1.2;
  background: transparent;
  border: 1px solid var(--line);
  min-height: 32px;
  border-radius: 6px;
  padding: 4px 8px;
  cursor: pointer;
}
.motion-line button:hover {
  color: var(--text);
}
.motion-line button[aria-pressed='true'] {
  background: var(--text, #efefef);
  color: var(--bg, #161718);
  border-color: transparent;
}
.motion-line input {
  flex: 1;
  min-width: 65px;
  width: 90px;
}
.motion-line span {
  color: var(--text-2);
  font-size: var(--text-sm);
}
@container (max-width: 480px) {
  .motion-controls:not(.explaining) > .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 90px), 1fr));
  }
  .motion-controls:not(.explaining) .camera span {
    grid-column: 1/-1;
  }
  .motion-controls:not(.explaining) > .choices button {
    padding-inline: 3px;
  }
}
@container (min-width: 500px) {
  .presets {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .playback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 20px;
  }
}
@container (min-width: 730px) {
  .presets:has(button:nth-child(3):last-child) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@container (min-width: 1030px) {
  .presets {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (pointer: coarse) {
  .motion-line button,
  .details summary {
    min-height: 44px;
  }
  .details summary {
    padding-block: 12px;
  }
}
</style>
