<script setup lang="ts">
import { isYoutubeAddress } from '~/utils/matchSetup'

/** Where the picture comes from: a film, a stream or YouTube. */
export type SourceKind = 'local_mp4' | 'rtmp' | 'youtube'
const kind = defineModel<SourceKind>('kind', { required: true })
const file = defineModel<File | null>('file', { required: true })
const url = defineModel<string>('url', { required: true })

const KINDS = [
  { value: 'local_mp4', label: '上傳影片' },
  { value: 'rtmp', label: '直播推流' },
  { value: 'youtube', label: 'YouTube' },
]
const choice = computed({
  get: () => kind.value as string,
  set: value => (kind.value = value as SourceKind),
})
const picker = useTemplateRef<HTMLInputElement>('picker')
const over = ref(false)
const refused = ref('')
function take(files: FileList | null | undefined) {
  over.value = false
  const [chosen] = files ?? []
  if (!chosen) return
  if (!/\.mp4$/i.test(chosen.name)) {
    refused.value = `「${chosen.name}」不是 MP4 影片。請先轉成 MP4。`
    return
  }
  refused.value = ''
  file.value = chosen
}
function pick(event: Event) {
  const input = event.target as HTMLInputElement
  take(input.files)
  // The same file can be chosen once more.
  input.value = ''
}
defineExpose({ open: () => picker.value?.click() })
</script>

<template>
  <div class="source">
    <UiTabs v-model="choice" :options="KINDS" aria-label="影片從哪裡來" class="source__kinds" />
    <input
      ref="picker"
      type="file"
      accept="video/mp4,.mp4"
      tabindex="-1"
      aria-hidden="true"
      @change="pick"
    />
    <template v-if="kind === 'local_mp4'">
      <slot v-if="file" name="film" :file="file" />
      <button
        v-else
        type="button"
        class="source__drop"
        :class="{ over }"
        @click="picker?.click()"
        @dragover.prevent="over = true"
        @dragleave="over = false"
        @drop.prevent="take($event.dataTransfer?.files)"
      >
        <strong>{{ over ? '放開就好' : '把整場影片拖到這裡' }}</strong>
        <span>或按一下選檔案，要 MP4</span>
      </button>
      <p v-if="refused" class="source__refused" role="alert">{{ refused }}</p>
    </template>
    <template v-else>
      <p v-if="kind === 'rtmp'" class="source__word">
        按下面的按鈕後，會給你推流網址和金鑰。開始推流後，每一球都會自己找出來。
      </p>
      <label v-else class="source__url">
        <span>影片或直播的網址</span>
        <input
          v-model="url"
          class="field"
          type="url"
          inputmode="url"
          autocomplete="off"
          placeholder="https://www.youtube.com/watch?v="
          :aria-invalid="Boolean(url) && !isYoutubeAddress(url)"
        />
        <small v-if="url && !isYoutubeAddress(url)" role="alert">這不是 YouTube 的網址。</small>
      </label>
      <SetupYoutubeLogin v-if="kind === 'youtube'" />
      <slot name="empty" />
    </template>
  </div>
</template>

<style scoped>
.source {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s4);
}
.source__kinds {
  justify-self: start;
}
.source > input {
  display: none;
}
.source__drop {
  width: 100%;
  min-height: clamp(180px, 34dvh, 340px);
  display: grid;
  place-content: center;
  gap: var(--s2);
  border: 1px dashed var(--line-2);
  border-radius: var(--r2);
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition:
    background-color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}
.source__drop.over {
  border-color: var(--text);
  background: var(--surface);
}
@media (hover: hover) {
  .source__drop:hover {
    border-color: var(--text-2);
    background: var(--surface);
  }
}
.source__drop strong {
  font-size: var(--text-xl);
  font-weight: var(--weight-strong);
}
.source__drop span,
.source__word {
  color: var(--text-2);
  font-size: var(--text-base);
}
.source__word {
  margin: 0;
  line-height: var(--leading);
}
.source__refused,
.source__url small {
  margin: 0;
  color: var(--bad);
  font-size: var(--text-md);
}
.source__url {
  display: grid;
  gap: var(--s2);
}
.source__url span {
  color: var(--text-2);
  font-size: var(--text-md);
}
.source__url input {
  font-size: var(--text-base);
}
</style>
