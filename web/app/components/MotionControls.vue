<script setup lang="ts">
import { CircleHelp } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useMotionSettings } from '~/composables/useMotionSettings'
import { motionPresets, type MotionScope } from '~/utils/motionLayers'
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
const presetNotes = {
  關閉: '回到原片，清除這裡的動作標記。',
  對外: '用原片跟拍擊球員，隱藏分析標記。',
  教練: '在原片看擊球員的關節和腳下位置。',
  技術: '在原片標出全員骨架和位置，保留原始抖動。',
} satisfies Record<keyof typeof motionPresets, string>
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
const presetKeys = Object.keys(motionPresets) as (keyof typeof motionPresets)[]
function preset(name: keyof typeof motionPresets) {
  opts.value = {
    ...motionPresets[name],
    rate: opts.value.rate,
    autoHighlight: opts.value.autoHighlight,
  }
  if (name !== '關閉') emit('activate')
}
const switches = [
  ['skeleton', '骨架連線'],
  ['projection', '腳下位置'],
  ['info', '動作與球況'],
  ['smooth', '減少抖動'],
  ['everyone', '標記全員'],
  ['zoom', '放大球員'],
  ['masks', '全部輪廓'],
] as const
function changeView(view: (typeof options)[number]['value']) {
  opts.value.view = view
  emit('activate')
}
function toggle(key: (typeof switches)[number][0]) {
  if (key === 'info') opts.value.info = !opts.value.info
  else if (key === 'masks') {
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
  emit('activate')
}
const details = computed(() => motionDetailSettings(opts.value, props.scope))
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
  if (opts.value.view !== 'video') return '切回「原片」可標記全員、顯示輪廓。'
  if (opts.value.everyone) return '全員共用已開啟的圖層，動作文字只標擊球員。'
  return '預設只標擊球員。開啟「標記全員」可一起看其他球員。'
})
function detail(key: MotionSwitch) {
  opts.value = toggleMotion(details.value, key)
  emit('activate')
}
</script>
<template>
  <section class="motion-controls" :class="{ explaining }" aria-label="球員動作">
    <div class="setup">
      <div class="motion-line heading">
        <strong>球員動作</strong>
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
      <div class="motion-line choices" role="group" aria-label="快速套用">
        <span>快速套用</span>
        <button
          v-for="name in presetKeys.filter(key => scope !== 'annotation' || key !== '對外')"
          :key="name"
          type="button"
          :aria-label="'套用' + name"
          :aria-description="presetNotes[name]"
          @click="preset(name)"
        >
          {{ name }}
          <small v-if="explaining">{{ presetNotes[name] }}</small>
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
    <p class="guide">{{ guide }}</p>
    <div class="motion-line choices" role="group" aria-label="動作圖層">
      <template v-for="[key, label] in switches" :key="key">
        <button
          v-if="key === 'info' || allowsMotionOption(opts, scope, key)"
          type="button"
          :aria-label="label"
          :aria-description="key === 'masks' ? allMasksNote : notes[key]"
          :aria-pressed="key === 'masks' ? allMasks : opts[key]"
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
}
.explaining .setup {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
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
  font-size: var(--text-xs);
}
@container (max-width: 480px) {
  .motion-controls:not(.explaining) .setup > .choices {
    flex: 1 0 100%;
  }
  .motion-controls:not(.explaining) .setup > .choices button {
    flex: 1;
  }
  .motion-controls:not(.explaining) > .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 90px), 1fr));
  }
  .motion-controls:not(.explaining) > .choices button {
    padding-inline: 3px;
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
