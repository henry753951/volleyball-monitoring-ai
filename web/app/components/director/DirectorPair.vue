<script setup lang="ts">
import { MonitorSmartphone, Smartphone } from 'lucide-vue-next'
import { renderSVG } from 'uqr'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'

/**
 * Joins a phone and the big screen. The screen shows a picture for the camera of the phone, and a
 * number for whoever has the desk open already.
 */
const props = defineProps<{ remote: DirectorDesk['link']['remote']; host?: boolean }>()
const { status, code, error } = props.remote
const route = useRoute()
const open = ref(false)
const input = ref('')
const paired = computed(() => status.value === 'paired')
const away = computed(() => status.value === 'away')
const joined = computed(() => paired.value || away.value)
const busy = computed(() => status.value === 'connecting' || status.value === 'waiting')
const label = computed(() => {
  if (away.value) return props.host ? '等手機回來' : '重新連線中'
  if (paired.value) return props.host ? '手機已連線' : '已連線'
  return props.host ? '手機遙控' : busy.value ? '連線中' : '連接螢幕'
})
const address = computed(() =>
  code.value
    ? `${window.location.origin}/director/${String(route.params.matchId)}?pair=${code.value}`
    : '',
)
/** Dark on white with its margin, so every camera reads it, also from some metres away. */
const picture = computed(() =>
  address.value ? renderSVG(address.value, { ecc: 'M', border: 2 }) : '',
)
function disconnect() {
  props.remote.disconnect()
  open.value = false
  input.value = ''
}
function type(event: Event) {
  const field = event.target as HTMLInputElement
  input.value = field.value = field.value.replace(/\D/g, '').slice(0, 6)
  if (input.value.length === 6) props.remote.join(input.value)
}
watch(open, value => {
  if (!value && busy.value) props.remote.disconnect()
  if (!value) input.value = ''
  if (value && props.host && !joined.value) props.remote.host()
})
watch(paired, value => {
  if (!value) return
  open.value = false
  input.value = ''
})
/** A wrong number is typed anew, not corrected digit by digit. */
watch(error, value => value && (input.value = ''))
</script>

<template>
  <UiPopover
    v-model:open="open"
    align="end"
    :side="host ? 'top' : 'bottom'"
    aria-label="手機和大螢幕"
  >
    <template #trigger>
      <button class="pair" :class="{ host, paired, away }" type="button" data-own-enter>
        <Smartphone v-if="host" :size="19" /><MonitorSmartphone v-else :size="18" />{{ label }}
      </button>
    </template>
    <section class="pair-body" :class="{ host }" data-own-enter @keydown.stop>
      <template v-if="joined">
        <strong>{{
          paired
            ? host
              ? '手機正在遙控'
              : '正在遙控大螢幕'
            : host
              ? '手機暫時離線'
              : '正在重新連線'
        }}</strong>
        <p>{{ paired ? '結束遙控，大螢幕會繼續播。' : '連上後會自動接回，不用再掃一次。' }}</p>
        <UiButton variant="secondary" @click="disconnect">結束遙控</UiButton>
      </template>
      <template v-else-if="host">
        <strong>用手機相機掃</strong>
        <!-- eslint-disable-next-line vue/no-v-html -- drawn from the own address and digits only -->
        <div
          v-if="picture"
          class="pair-code"
          role="img"
          aria-label="手機遙控的 QR code"
          v-html="picture"
        />
        <div v-else class="pair-code" aria-hidden="true" />
        <p>或在手機的導播台按「連接螢幕」，輸入</p>
        <output aria-label="號碼">{{
          code ? `${code.slice(0, 3)} ${code.slice(3)}` : '··· ···'
        }}</output>
        <UiButton v-if="error" @click="remote.host()">再試一次</UiButton>
      </template>
      <template v-else>
        <strong>大螢幕上的號碼</strong>
        <input
          :value="input"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          aria-label="大螢幕上的 6 位數號碼"
          placeholder="000000"
          maxlength="7"
          :disabled="busy"
          @input="type"
        />
        <p>
          {{
            busy ? '連線中' : '在大螢幕右下角按「手機遙控」就會看到。用手機相機掃 QR code 更快。'
          }}
        </p>
      </template>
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
.pair.away {
  color: var(--warn);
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
.pair-body {
  box-sizing: border-box;
  width: min(304px, 78vw);
  max-height: 80dvh;
  display: grid;
  gap: 12px;
  overflow-y: auto;
  padding: 10px;
  font-size: 16px;
}
.pair-body.host {
  justify-items: center;
  text-align: center;
}
.pair-body strong {
  font-size: 18px;
}
.pair-body p {
  margin: 0;
  color: var(--text-2);
  font-size: 14px;
  line-height: 1.6;
}
.pair-code {
  width: 220px;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 8px;
  background: #fff;
}
.pair-code :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
.pair-body output,
.pair-body input {
  color: var(--text);
  font-family: var(--figures);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.pair-body output {
  font-size: 40px;
  font-weight: 600;
  letter-spacing: 3px;
  line-height: 1.1;
}
.pair-body input {
  width: 100%;
  min-width: 0;
  min-height: 60px;
  box-sizing: border-box;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
  font-size: 32px;
  letter-spacing: 8px;
}
.pair-body .error {
  color: var(--warn);
}
</style>
