<script setup lang="ts">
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
  ['skeleton', '骨架'],
  ['projection', '地面投影'],
  ['info', '動作細節'],
  ['smooth', '平滑'],
  ['everyone', '所有球員'],
  ['zoom', '放大'],
  ['masks', '分割輪廓'],
] as const
function changeView(view: (typeof options)[number]['value']) {
  opts.value.view = view
  emit('activate')
}
function toggle(key: (typeof switches)[number][0]) {
  if (key === 'info') opts.value.info = !opts.value.info
  else if (key === 'masks') {
    const next = !opts.value.masks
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
function detail(key: MotionSwitch) {
  opts.value = toggleMotion(details.value, key)
  emit('activate')
}
</script>
<template>
  <section class="motion-controls" aria-label="球員動作">
    <div class="motion-line">
      <strong>球員動作</strong>
      <button
        v-for="name in presetKeys.filter(key => scope !== 'annotation' || key !== '對外')"
        :key="name"
        type="button"
        :aria-label="'套用' + name"
        @click="preset(name)"
      >
        {{ name }}
      </button>
    </div>
    <div v-if="scope !== 'annotation'" class="motion-line">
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
    <div class="motion-line">
      <template v-for="[key, label] in switches" :key="key">
        <button
          v-if="key === 'info' || allowsMotionOption(opts, scope, key)"
          type="button"
          :aria-pressed="opts[key]"
          @click="toggle(key)"
        >
          {{ label }}
        </button>
      </template>
    </div>
    <details class="details">
      <summary>逐項調整</summary>
      <div class="motion-line" v-for="(options, group) in motionSwitches" :key="group">
        <span>{{ group }}</span>
        <template v-for="[key, label] in options" :key="key">
          <button
            v-if="
              (key === 'masks' || !switches.some(([k]) => k === key)) &&
              allowsMotionOption(opts, scope, key)
            "
            type="button"
            :aria-pressed="!!details[key]"
            @click="detail(key)"
          >
            {{ label }}
          </button>
        </template>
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
    <div v-if="scope !== 'annotation'" class="motion-line">
      <button
        type="button"
        :aria-pressed="opts.autoHighlight"
        @click="opts.autoHighlight = !opts.autoHighlight"
      >
        自動精華
      </button>
      <span>單球播完，再看關鍵一擊</span>
    </div>
    <div v-if="scope === 'stage'" class="motion-line">
      <span>精華擊球速度</span
      ><button
        v-for="rate in [0.25, 0.4, 0.5, 1]"
        :key="rate"
        type="button"
        :aria-pressed="opts.rate === rate"
        @click="opts.rate = rate"
      >
        {{ rate }}×
      </button>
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
.motion-line strong {
  margin-right: auto;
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
@media (pointer: coarse) {
  .motion-line button {
    min-height: 42px;
  }
}
</style>
