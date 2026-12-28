<script setup lang="ts">
import { Minus, Plus, SlidersHorizontal } from 'lucide-vue-next'
import {
  MOST_PER_SET,
  presetOf,
  reelKinds,
  reelPresets,
  reelWeights,
  WEIGHTS,
  type ReelKind,
  type ReelPreset,
  type ReelRules,
  type ReelWeight,
  type Weight,
} from '~/utils/reelRules'

const props = defineProps<{ rules: ReelRules; count: number; seconds: number }>()
const emit = defineEmits<{ change: [rules: ReelRules] }>()
const open = ref(false)
const preset = computed(() => presetOf(props.rules))
const names = Object.keys(reelPresets) as ReelPreset[]
const change = (part: Partial<ReelRules>) => emit('change', { ...props.rules, ...part })
function kind(key: ReelKind) {
  const { kinds } = props.rules
  const next = kinds.includes(key) ? kinds.filter(item => item !== key) : [...kinds, key]
  if (next.length) change({ kinds: reelKinds.map(k => k.key).filter(k => next.includes(k)) })
}
const weigh = (key: ReelWeight, value: string) => change({ [key]: Number(value) as Weight })
function more(step: number) {
  const { perSet } = props.rules
  if (perSet === null) {
    if (step < 0) change({ perSet: MOST_PER_SET })
    return
  }
  const next = perSet + step
  change({ perSet: next > MOST_PER_SET ? null : Math.max(1, next) })
}
const length = computed(() => {
  const s = Math.round(props.seconds)
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`
})
</script>

<template>
  <section class="rules" aria-label="精彩回顧的規則">
    <button type="button" class="head" :aria-expanded="open" @click="open = !open">
      <SlidersHorizontal :size="15" aria-hidden="true" />
      <span>挑球規則</span>
      <b>{{ preset ?? '自訂' }}</b>
      <small>{{ props.count }} 球 · {{ length }}</small>
    </button>
    <div class="fold" :class="{ open }" :inert="!open">
      <div class="body">
        <div class="presets" role="group" aria-label="現成的規則">
          <button
            v-for="name in names"
            :key="name"
            type="button"
            :aria-pressed="preset === name"
            @click="emit('change', reelPresets[name])"
          >
            {{ name }}
          </button>
        </div>
        <div class="row">
          <span>每局最多</span>
          <div class="count">
            <button
              type="button"
              aria-label="少一球"
              :disabled="props.rules.perSet === 1"
              @click="more(-1)"
            >
              <Minus :size="14" />
            </button>
            <output>{{ props.rules.perSet === null ? '全部' : `${props.rules.perSet} 球` }}</output>
            <button
              type="button"
              aria-label="多一球"
              :disabled="props.rules.perSet === null"
              @click="more(1)"
            >
              <Plus :size="14" />
            </button>
          </div>
        </div>
        <div class="row">
          <span>哪種得分</span>
          <div class="segments">
            <button
              v-for="item in reelKinds"
              :key="item.key"
              type="button"
              :aria-pressed="props.rules.kinds.includes(item.key)"
              :disabled="props.rules.kinds.length === 1 && props.rules.kinds[0] === item.key"
              @click="kind(item.key)"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <template v-if="props.rules.perSet !== null">
          <div v-for="item in reelWeights" :key="item.key" class="row">
            <UiTooltip :content="item.why" side="right">
              <span class="why">{{ item.label }}</span>
            </UiTooltip>
            <div class="segments" role="group" :aria-label="item.label">
              <button
                v-for="step in WEIGHTS"
                :key="step.value"
                type="button"
                :aria-pressed="String(props.rules[item.key]) === step.value"
                @click="weigh(item.key, step.value)"
              >
                {{ step.label }}
              </button>
            </div>
          </div>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rules {
  border-bottom: 1px solid var(--line);
  font-size: var(--text-sm);
}
button {
  cursor: pointer;
  transition:
    background-color 0.15s,
    color 0.15s;
}
button:disabled {
  cursor: default;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 0 14px;
  text-align: left;
}
.head:hover {
  background: var(--hover);
}
.head b {
  font-weight: 600;
}
.head small {
  margin-left: auto;
  color: var(--text-2);
  font-size: inherit;
  font-variant-numeric: tabular-nums;
}
.fold {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.fold.open {
  grid-template-rows: 1fr;
}
.body {
  display: grid;
  gap: 10px;
  min-height: 0;
  overflow: hidden;
  padding: 0 14px;
}
.fold.open .body {
  padding-bottom: 14px;
}
.presets {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.presets button {
  min-height: 34px;
  border-radius: 7px;
  background: var(--surface);
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 32px;
}
.row > span,
.why {
  color: var(--text-2);
  white-space: nowrap;
}
.segments,
.count {
  display: flex;
  width: 190px;
  padding: 2px;
  border-radius: 7px;
  background: var(--surface);
}
.segments button {
  flex: 1;
  min-height: 28px;
  border-radius: 5px;
}
.count {
  align-items: center;
  justify-content: space-between;
}
.count button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 28px;
  border-radius: 5px;
}
.count button:disabled {
  opacity: 0.35;
}
.count output {
  font-variant-numeric: tabular-nums;
}
:is(.segments, .count, .presets) button:not(:disabled):hover {
  background: var(--hover);
}
:is(.segments, .presets) button[aria-pressed='true'] {
  background: var(--chosen);
  font-weight: 600;
}
@media (prefers-reduced-motion: reduce) {
  .fold,
  button {
    transition: none;
  }
}
</style>
