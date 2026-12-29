<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import type { DeepReadonly } from 'vue'
import type { Match } from '~/lib/app/coreDomain'
import { sizeText } from '~/utils/match/setupProgress'
import UiButton from '~/components/ui/Button.vue'

const props = defineProps<{
  match: DeepReadonly<Match> | null
  /** What the films of this match take on the disk. */
  bytes?: string
  open: boolean
  pending: boolean
  error: Error | null
}>()
const emit = defineEmits<{ close: []; confirm: [] }>()
const confirmation = ref('')
watch(
  () => props.open,
  open => {
    if (open) confirmation.value = ''
  },
)
</script>

<template>
  <UiAnimatedModal
    :open="open"
    title="刪除場次"
    description="刪除後不能復原"
    width="compact"
    @close="emit('close')"
  >
    <div class="delete-dialog">
      <div class="delete-warning">
        <TriangleAlert :size="19" />
        <p>
          <strong>{{ match?.title }}</strong
          ><span
            >名單、標記、影片和分析結果都會一起刪除。正在進來的影片或直播會停止。{{
              Number(bytes) ? `會空出 ${sizeText(Number(bytes))}。` : ''
            }}</span
          >
        </p>
      </div>
      <label
        ><span>輸入「刪除」以確認</span><input v-model="confirmation" autocomplete="off"
      /></label>
      <p v-if="error" class="delete-error" role="alert">{{ error.message }}</p>
    </div>
    <template #footer
      ><UiButton variant="ghost" :disabled="pending" @click="emit('close')">取消</UiButton
      ><UiButton
        variant="destructive"
        :disabled="pending || confirmation !== '刪除'"
        @click="emit('confirm')"
        >{{ pending ? '刪除中…' : '刪除場次' }}</UiButton
      ></template
    >
  </UiAnimatedModal>
</template>

<style scoped>
.delete-dialog {
  display: grid;
  gap: 16px;
  padding: 18px;
  overflow: auto;
}
.delete-warning {
  display: grid;
  grid-template-columns: 24px 1fr;
  gap: 10px;
  color: var(--bad);
}
.delete-warning p {
  display: grid;
  gap: 4px;
  margin: 0;
}
.delete-warning strong {
  color: var(--text);
  font-size: var(--control-text);
}
.delete-warning span {
  font-size: var(--float-text);
  line-height: 1.55;
}
.delete-dialog label {
  display: grid;
  gap: 7px;
  color: #a1a1aa;
  font-size: var(--float-text);
}
.delete-dialog input {
  min-height: var(--control);
  padding: 0 11px;
  border: 1px solid #3f3f46;
  border-radius: 8px;
  outline: 0;
  background: #111114;
  color: #fff;
}
.delete-dialog input:focus {
  border-color: #a1a1aa;
}
.delete-error {
  margin: 0;
  color: #fca5a5;
  font-size: var(--float-text);
}
</style>
