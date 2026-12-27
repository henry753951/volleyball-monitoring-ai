<script setup lang="ts">
import { MonitorSmartphone, Smartphone } from 'lucide-vue-next'
import type { DirectorDesk } from '~/composables/useDirectorDesk'

const props = defineProps<{ remote: DirectorDesk['link']['remote']; host?: boolean }>()
const { status, code, error } = props.remote
const open = ref(false)
const input = ref('')
const paired = computed(() => status.value === 'paired')
const busy = computed(() => status.value === 'connecting' || status.value === 'waiting')
const label = computed(() =>
  paired.value ? (props.host ? '手機已連線' : '已連線') : props.host ? '手機遙控' : '連接螢幕',
)
function disconnect() {
  props.remote.disconnect()
  open.value = false
  input.value = ''
}
watch(open, value => {
  if (!value && busy.value) props.remote.disconnect()
  if (!value) input.value = ''
  if (value && props.host && !paired.value) props.remote.host()
})
watch(paired, value => {
  if (value) {
    open.value = false
    input.value = ''
  }
})
</script>
<template>
  <UiPopover
    v-model:open="open"
    align="end"
    :side="host ? 'top' : 'bottom'"
    aria-label="大螢幕配對"
  >
    <template #trigger>
      <button class="pair" :class="{ host, paired }" type="button" data-own-enter>
        <Smartphone v-if="host" :size="19" /><MonitorSmartphone v-else :size="18" />{{ label }}
      </button>
    </template>
    <section class="pair-body" data-own-enter @keydown.stop>
      <strong>{{ paired ? '遙控已連線' : host ? '用手機遙控這場比賽' : '連接大螢幕' }}</strong>
      <template v-if="paired">
        <p>斷開遙控後，大螢幕會繼續播放。</p>
        <UiButton variant="secondary" @click="disconnect">斷開遙控</UiButton>
      </template>
      <template v-else-if="host">
        <p>用同一帳號在手機開啟本場導播台，點「連接螢幕」輸入配對碼。</p>
        <output v-if="code" aria-label="配對碼">{{ code.slice(0, 4) }} {{ code.slice(4) }}</output>
        <p v-if="code">兩分鐘內有效，限用一次。</p>
        <p v-else-if="busy">正在取得配對碼…</p>
        <UiButton v-if="error" @click="remote.host()">重新取得配對碼</UiButton>
        <UiButton variant="ghost" @click="disconnect">取消</UiButton>
      </template>
      <form v-else @submit.prevent="remote.join(input)">
        <p>用同一帳號在電腦開啟本場大螢幕，點右下角「手機遙控」。</p>
        <input
          v-model="input"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          aria-label="配對碼"
          placeholder="8 位數配對碼"
          maxlength="9"
          :disabled="busy"
        />
        <UiButton type="submit" :disabled="busy || !/^\d{8}$/.test(input.replace(/[\s-]/g, ''))">{{
          busy ? '連線中…' : '連線'
        }}</UiButton>
      </form>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </section>
  </UiPopover>
</template>
<style scoped>
.pair {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  flex: none;
  background: transparent;
  border: 0;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  padding: 0 6px;
  cursor: pointer;
}
.pair.paired {
  color: var(--next);
}
.pair.host {
  min-height: 48px;
  font-size: 16px;
  background: #12171dee;
  color: white;
  border: 1px solid #ffffff42;
  border-radius: 6px;
  padding: 0 15px;
}
.pair-body,
.pair-body form {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.pair-body {
  box-sizing: border-box;
  width: min(304px, 78vw);
  max-height: 68dvh;
  overflow-y: auto;
  padding: 10px;
  font-size: 16px;
}
.pair-body p {
  font-size: 14px;
  line-height: 1.6;
  margin: 0;
  color: var(--text-2);
}
.pair-body output,
.pair-body input {
  border-radius: 10px;
  padding: 12px;
  background: var(--surface);
  color: var(--text);
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.pair-body input {
  border: 1px solid var(--line);
  font-size: 18px;
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  letter-spacing: 2px;
}
.pair-body output {
  font-size: 32px;
  font-weight: 600;
  letter-spacing: 3px;
}
.pair-body .error {
  color: var(--warn);
}
</style>
