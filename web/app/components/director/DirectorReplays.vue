<script setup lang="ts">
import type { LookState } from '~/composables/director/useLook'
import type { StageReplay } from '~/utils/replay/motionLayers'
import { lookReplays, stageReplays, withReplays } from '~/utils/director/scenarios'

/** Which replays follow the first pass. Several play one after the other, in this order. */
const props = defineProps<{ state: LookState }>()
const WHAT: Record<StageReplay, string> = {
  orbit: '實景慢慢轉成 3D，再轉回來',
  slow: '同一個畫面放慢',
  figure: '整段都是虛擬球場和球員',
}
const chosen = computed(() => lookReplays(props.state.look.value, 'stage'))
function toggle(value: StageReplay) {
  const next = chosen.value.includes(value)
    ? chosen.value.filter(item => item !== value)
    : [...chosen.value, value]
  props.state.edit(withReplays(props.state.look.value, next, 'stage'))
}
</script>

<template>
  <div class="replays" role="group" aria-label="重播方式，可以選好幾種">
    <button
      :title="WHAT[item.value]"
      v-for="item in stageReplays"
      :key="item.value"
      type="button"
      :aria-pressed="chosen.includes(item.value)"
      @click="toggle(item.value)"
    >
      {{ item.label }}
    </button>
  </div>
</template>

<style scoped>
.replays {
  min-width: 0;
  display: flex;
  gap: 4px;
}
button {
  min-width: 0;
  min-height: 28px;
  flex: 1;
  justify-content: center;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 5px;
  border: 0;
  border-radius: var(--r2);
  background: var(--surface-2);
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}
button:hover {
  color: var(--text);
}
button[aria-pressed='true'] {
  background: var(--fill);
  color: var(--on-fill);
  font-weight: var(--weight-strong);
}
button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}
</style>
