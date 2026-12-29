<script setup lang="ts">
import { readState } from '~/lib/app/readState'

/** The state of the line, one word in the bar. A tap shows what it means and the data saver. */
withDefaults(defineProps<{ live?: boolean }>(), { live: true })
const { state } = useCoachSocket()
const net = useNetHealth()
const saver = useDataSaver()
const open = ref(false)
const route = useRoute()
const ended = computed(() => readState.value === 'ended')
const login = computed(() => ({
  path: '/login',
  query: { auth: 'required', redirect: route.fullPath },
}))

const dataTime = computed(() =>
  net.dataAgeMs.value === null
    ? null
    : new Intl.DateTimeFormat('zh-TW', {
        hour: '2-digit',
        hourCycle: 'h23',
        minute: '2-digit',
      }).format(Date.now() - net.dataAgeMs.value),
)
const status = computed(() => {
  if (ended.value)
    return {
      tone: 'bad' as const,
      label: '登入已過期',
      line: '畫面是上次的資料。重新登入後會繼續更新。',
    }
  switch (net.level.value) {
    case 'offline':
      return {
        tone: 'bad' as const,
        label: '離線',
        line: '畫面是上次的資料，連上後會自動更新。',
      }
    case 'bad':
      return { tone: 'warn' as const, label: '連線不穩', line: '更新會慢一點，不用重新整理。' }
    case 'slow':
      return { tone: 'warn' as const, label: '連線較慢', line: '更新會慢一點，不用重新整理。' }
    default:
      if (readState.value === 'refused')
        return { tone: 'warn' as const, label: '沒有更新', line: '伺服器有問題，會自動再試。' }
      if (state.value !== 'online' && net.dataAgeMs.value === null)
        return { tone: 'neutral' as const, label: '連線中', line: '正在讀第一筆資料。' }
      return state.value === 'online'
        ? { tone: 'good' as const, label: '即時', line: '有新的回合會馬上出現。' }
        : { tone: 'good' as const, label: '已連線', line: '每幾秒更新一次。' }
  }
})
const rate = computed(() => {
  const kbps = net.downKbps.value
  return kbps === null ? null : `${(kbps / 1_000).toFixed(kbps < 10_000 ? 1 : 0)} Mbps`
})
const modes = [
  { value: 'auto', label: '自動' },
  { value: 'on', label: '開' },
  { value: 'off', label: '關' },
]
const mode = computed({
  get: () => saver.mode.value as string,
  set: value => saver.setMode(value as typeof saver.mode.value),
})
</script>

<template>
  <UiPopover
    v-if="live || status.tone !== 'good' || open"
    :open="open"
    side="bottom"
    align="end"
    aria-label="連線狀態"
    @update:open="open = $event"
  >
    <template #trigger>
      <button type="button" class="line" :aria-label="`連線狀態：${status.label}`">
        <UiChip :tone="status.tone"
          ><span class="line__word" :class="{ 'is-kept': ended }"
            >{{ status.label
            }}<template v-if="net.level.value === 'offline' && dataTime"
              >・{{ dataTime }} 的資料</template
            ></span
          ></UiChip
        >
      </button>
    </template>
    <div class="line__panel">
      <strong>{{ status.label }}</strong>
      <p>{{ status.line }}</p>
      <UiButton v-if="ended" block class="line__login" :to="login">重新登入</UiButton>
      <dl>
        <template v-if="net.rttMs.value !== null"
          ><dt>延遲</dt>
          <dd>{{ net.rttMs.value }} 毫秒</dd></template
        >
        <template v-if="rate"
          ><dt>下載</dt>
          <dd>{{ rate }}</dd></template
        >
        <dt>資料時間</dt>
        <dd>{{ dataTime ?? '還沒有資料' }}</dd>
      </dl>
      <div class="line__saver">
        <div>
          <b>省流量</b>
          <small>少載影片，更新慢一點</small>
        </div>
        <UiTabs v-model="mode" as="filter" :options="modes" aria-label="省流量" />
      </div>
    </div>
  </UiPopover>
</template>

<style scoped>
.line {
  min-width: var(--tap);
  min-height: var(--tap);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 var(--s2);
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.line__word {
  color: var(--text);
}
.line :deep(.ui-chip) {
  font-size: var(--text-md);
}
@media (hover: hover) {
  .line:hover {
    background: var(--hover);
  }
}
.line__panel {
  width: min(320px, calc(100vw - 48px));
  padding: var(--s2) var(--s3) var(--s3);
}
.line__panel strong {
  font-size: var(--text-base);
}
.line__panel p {
  margin: 2px 0 var(--s3);
  color: var(--text-2);
  font-size: var(--text-md);
}
.line__login {
  margin-bottom: var(--s3);
}
.line__panel dl {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--s2) var(--s4);
  margin: 0;
  padding: var(--s3) 0;
  border-block: 1px solid var(--line);
  font-size: var(--text-md);
}
.line__panel dt {
  color: var(--text-2);
}
.line__panel dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.line__saver {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin-top: var(--s3);
}
.line__saver b,
.line__saver small {
  display: block;
}
.line__saver b {
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
.line__saver small {
  color: var(--text-2);
  font-size: var(--text-xs);
}
@media (max-width: 1100px) {
  .line__word:not(.is-kept) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
</style>
