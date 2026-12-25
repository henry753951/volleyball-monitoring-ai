<script setup lang="ts">
import { DialogDescription } from 'reka-ui'
import { Check, Play, ScanSearch, WandSparkles, X } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import UiButton from '~/components/ui/Button.vue'
import UiSwitch from '~/components/ui/Switch.vue'
import {
  CONFIDENT_PROPOSAL,
  followSummary,
  formatCaptureTime,
  isScanActive,
  proposalSeconds,
  type RallyScanClient,
  type RallyScanState,
} from '~/lib/rallyScan'

const props = defineProps<{
  open: boolean
  matchId: string
  captureSessionId: string | null
  client: RallyScanClient
}>()
const emit = defineEmits<{ close: []; changed: []; seek: [captureTimeUs: string] }>()

const scan = ref<RallyScanState | null>(null)
const loaded = ref(false)
const pending = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | null = null
let generation = 0

const following = computed(() => Boolean(scan.value?.live) && isScanActive(scan.value))
const active = computed(() => isScanActive(scan.value) && !scan.value?.live)
const proposals = computed(() => scan.value?.proposals ?? [])
const confident = computed(() =>
  proposals.value.filter(item => item.confidence >= CONFIDENT_PROPOSAL),
)
const percent = computed(() => Math.round((scan.value?.progress ?? 0) * 100))

const messageOf = (cause: unknown) =>
  cause instanceof Error && cause.message ? cause.message : '操作失敗，請再試一次。'

function stopPolling() {
  if (timer) clearTimeout(timer)
  timer = null
}

async function load() {
  stopPolling()
  const current = ++generation
  if (!props.open || !props.captureSessionId) return
  try {
    const next = await props.client.load(props.matchId, props.captureSessionId)
    if (current !== generation) return
    scan.value = next
    loaded.value = true
  } catch (cause) {
    if (current !== generation) return
    error.value = messageOf(cause)
  }
  if (active.value || following.value) timer = setTimeout(load, 5_000)
}

async function perform(work: () => Promise<void>) {
  if (pending.value) return
  pending.value = true
  error.value = null
  notice.value = null
  try {
    await work()
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    pending.value = false
  }
  await load()
}

const start = (automatic: boolean) =>
  perform(async () => {
    if (props.captureSessionId)
      await props.client.start(props.matchId, props.captureSessionId, automatic)
  })
const cancel = () =>
  perform(async () => {
    if (scan.value) await props.client.cancel(scan.value.scan_run_id)
  })
const follow = (enabled: boolean) =>
  perform(async () => {
    if (props.captureSessionId)
      await props.client.follow(props.matchId, props.captureSessionId, enabled)
  })
const accept = (ids: string[]) =>
  perform(async () => {
    const decisions = await props.client.accept(ids)
    const failed = decisions.filter(item => !item.accepted)
    const created = decisions.length - failed.length
    notice.value = `已建立 ${created} 個回合草稿${failed.length ? `，${failed.length} 個未建立：${failed[0]!.message}` : ''}。`
    if (created) emit('changed')
  })
const dismiss = (id: string) => perform(() => props.client.dismiss([id]))

watch(
  () => [props.open, props.captureSessionId] as const,
  () => {
    scan.value = null
    loaded.value = false
    error.value = null
    notice.value = null
    void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  generation += 1
  stopPolling()
})
</script>

<template>
  <UiAnimatedModal :open="open" title="AI 回合" @close="emit('close')">
    <div class="scan-dialog">
      <DialogDescription>
        新影片一進來，AI
        就會自己找回合、送出分析並判斷得分，上傳和直播都一樣。「全自動」會把目前的影片重新找一次：找出整場的回合、直接送出分析，並自動判斷得分、換局與換邊。「只找回合」則先列出來由你決定。你標過的回合和得分都不會被改掉。
      </DialogDescription>
      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <p v-if="notice" class="message" role="status">{{ notice }}</p>
      <p
        v-if="scan && (scan.status === 'FAILED' || scan.error_message)"
        class="message error"
        role="alert"
      >
        {{ scan.status === 'FAILED' ? '部分影片掃描失敗：' : ''
        }}{{ scan.error_message ?? '原因不明' }}。已找到的回合仍可使用。
      </p>
      <div v-if="following" class="progress" role="status">
        <UiSwitch
          :model-value="scan?.following ?? false"
          :disabled="pending"
          aria-label="邊收影片邊找回合"
          @update:model-value="follow"
        />
        <span>{{ followSummary(scan) }}</span>
      </div>
      <div v-if="active" class="progress" role="status">
        <progress :value="percent" max="100" aria-label="掃描進度" />
        <span>{{ scan?.automatic ? '全自動處理中' : '掃描中' }} {{ percent }}%</span>
      </div>
      <ul v-if="proposals.length" class="proposals">
        <li v-for="item in proposals" :key="item.proposal_id">
          <button
            type="button"
            class="jump"
            :aria-label="`跳到 ${formatCaptureTime(item.start_us)}`"
            @click="emit('seek', item.start_us)"
          >
            <Play :size="13" />
            <strong>{{ formatCaptureTime(item.start_us) }}</strong>
            <span>{{ proposalSeconds(item).toFixed(0) }} 秒</span>
          </button>
          <span class="confidence" :class="{ low: item.confidence < CONFIDENT_PROPOSAL }">
            {{ item.confidence < CONFIDENT_PROPOSAL ? '請確認' : '信心高' }}
            {{ Math.round(item.confidence * 100) }}%
          </span>
          <UiButton :disabled="pending" @click="accept([item.proposal_id])">
            <Check :size="13" />接受
          </UiButton>
          <button
            type="button"
            class="dismiss"
            :disabled="pending"
            :aria-label="`忽略 ${formatCaptureTime(item.start_us)} 的建議`"
            @click="dismiss(item.proposal_id)"
          >
            <X :size="14" />
          </button>
        </li>
      </ul>
      <p v-else-if="loaded && !active && !following" class="empty">
        {{
          scan?.status === 'COMPLETED'
            ? '沒有待處理的回合建議。'
            : '還沒處理這段影片。處理會在背景進行，可以關閉視窗。'
        }}
      </p>
    </div>
    <template #footer>
      <UiButton v-if="active" variant="ghost" :disabled="pending" @click="cancel">
        取消掃描
      </UiButton>
      <UiButton
        v-else-if="!following"
        variant="ghost"
        :disabled="pending || !loaded || !captureSessionId"
        @click="start(false)"
      >
        <ScanSearch :size="15" />只找回合
      </UiButton>
      <UiButton
        v-if="!active && !following"
        :disabled="pending || !loaded || !captureSessionId"
        @click="start(true)"
      >
        <WandSparkles :size="15" />全自動
      </UiButton>
      <UiButton
        v-if="confident.length"
        variant="ghost"
        :disabled="pending"
        @click="accept(confident.map(item => item.proposal_id))"
      >
        <Check :size="15" />接受信心高的 {{ confident.length }} 個
      </UiButton>
    </template>
  </UiAnimatedModal>
</template>

<style scoped>
.scan-dialog {
  display: grid;
  gap: 10px;
  padding: 18px;
}
.scan-dialog > p {
  margin: 0;
  color: #a1a1aa;
  font-size: 0.75rem;
  line-height: 1.55;
}
.scan-dialog > .message {
  color: #d4dbe2;
}
.scan-dialog > .error {
  color: #f5a3a3;
}
.progress {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #d4dbe2;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.progress progress {
  flex: 1;
}
.proposals {
  max-height: min(46vh, 420px);
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.proposals li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 8px;
  background: #15181b;
}
.jump,
.dismiss {
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #dfe5ea;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.jump:hover,
.dismiss:hover:not(:disabled) {
  background: #232a31;
}
.jump span {
  color: #929ba4;
}
.dismiss {
  width: 32px;
  justify-content: center;
}
.dismiss:disabled {
  opacity: 0.5;
}
.confidence {
  color: #8fd3a8;
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}
.confidence.low {
  color: #f5cf82;
}
</style>
