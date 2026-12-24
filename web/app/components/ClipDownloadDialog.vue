<script setup lang="ts">
import { DialogDescription } from 'reka-ui'
import { Download, FileArchive, Film } from 'lucide-vue-next'
import { ref, watch } from 'vue'
import UiButton from '~/components/ui/Button.vue'

const props = defineProps<{
  open: boolean
  rallyId: string | null
  analysisRunId: string | null
  title: string
}>()
const emit = defineEmits<{ close: [] }>()
const mode = ref<'video' | 'dataset'>('video')

watch(
  () => props.open,
  open => {
    if (open) mode.value = 'video'
  },
)

function download() {
  if (!props.rallyId) return
  const href =
    mode.value === 'dataset' && props.analysisRunId
      ? `/api/v1/analysis-runs/${encodeURIComponent(props.analysisRunId)}/dataset.zip`
      : `/api/v1/analysis/rallies/${encodeURIComponent(props.rallyId)}/clip`
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = ''
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  emit('close')
}
</script>

<template>
  <UiAnimatedModal :open="open" title="下載片段" width="compact" @close="emit('close')">
    <div class="download-dialog">
      <DialogDescription>{{ title }}</DialogDescription>
      <label :class="{ selected: mode === 'video' }"
        ><input v-model="mode" type="radio" value="video" /><Film :size="18" /><span
          ><strong>影片</strong><small>原始畫質的片段。</small></span
        ></label
      >
      <label :class="{ selected: mode === 'dataset', disabled: !analysisRunId }"
        ><input
          v-model="mode"
          type="radio"
          value="dataset"
          :disabled="!analysisRunId"
        /><FileArchive :size="18" /><span
          ><strong>完整資料（ZIP）</strong
          ><small>{{
            analysisRunId
              ? '影片，加上球員、球、場地和擊球的分析資料與人工修正。給研究人員用。'
              : '這個片段還沒有分析好。'
          }}</small></span
        ></label
      >
    </div>
    <template #footer
      ><UiButton variant="ghost" @click="emit('close')">取消</UiButton
      ><UiButton :disabled="!rallyId || (mode === 'dataset' && !analysisRunId)" @click="download"
        ><Download :size="15" />開始下載</UiButton
      ></template
    >
  </UiAnimatedModal>
</template>

<style scoped>
.download-dialog {
  display: grid;
  gap: 8px;
  padding: 18px;
}
.download-dialog > p {
  margin: 0 0 5px;
  color: var(--text-2);
  font-size: var(--text-sm);
  line-height: 1.55;
}
.download-dialog label {
  min-height: 64px;
  display: grid;
  grid-template-columns: auto 22px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: var(--control-radius);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}
.download-dialog label.selected {
  border-color: var(--fill);
  background: var(--surface-2);
  color: var(--text);
}
.download-dialog label.disabled {
  cursor: not-allowed;
  opacity: 0.48;
}
.download-dialog label > span {
  display: grid;
  gap: 3px;
}
.download-dialog strong {
  font-size: var(--text-sm);
}
.download-dialog small {
  color: var(--text-2);
  font-size: var(--text-xs);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
</style>
