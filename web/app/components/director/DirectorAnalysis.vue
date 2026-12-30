<script setup lang="ts">
import { Pause, Play } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { isScanActive } from '~/lib/match/rallyScan'
import { liveCaptureId } from '~/utils/stage/stagePresentation'

/** Holds the search for rallies while a stream shows a warm-up or a break. */
const props = defineProps<{ match: CoachMatchState['match']; compact?: boolean }>()
const captureId = computed(() => liveCaptureId(props.match))
const { scan, follow } = useRallyScan(
  () => props.match.id,
  captureId,
  () => captureId.value !== null,
)
const wanted = ref<boolean | null>(null)
/** Null while there is nothing to hold: no stream, or somebody who may only watch. */
const running = computed(() => {
  if (!captureId.value || !scan.value?.live || !isScanActive(scan.value)) return null
  return wanted.value ?? Boolean(scan.value.following)
})
async function toggle() {
  if (running.value === null || wanted.value !== null) return
  wanted.value = !running.value
  try {
    await follow(wanted.value)
  } catch (cause) {
    console.warn('[scan]', cause)
    toast.error('沒有改成功，請再試一次')
  } finally {
    wanted.value = null
  }
}
</script>

<template>
  <button
    v-if="running !== null"
    type="button"
    class="hold"
    :class="{ held: !running, compact }"
    data-own-enter
    :title="running ? '先不找新的回合，影片照常錄' : '從現在開始找新的回合'"
    @click="toggle"
  >
    <component :is="running ? Pause : Play" :size="16" fill="currentColor" aria-hidden="true" />{{
      running ? '暫停分析' : '繼續分析'
    }}
  </button>
</template>

<style scoped>
.hold {
  min-height: 44px;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 var(--s3);
  border: 0;
  border-radius: var(--r1);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  white-space: nowrap;
  cursor: pointer;
}
.hold.held {
  color: var(--warn);
  font-weight: var(--weight-strong);
}
@media (hover: hover) {
  .hold:hover {
    background: var(--surface);
  }
}
</style>
