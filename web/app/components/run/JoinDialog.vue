<script setup lang="ts">
import { toast } from 'vue-sonner'
import { createAiWorkerToken, rotateAiWorkerToken } from '~/lib/match/operationsMonitor'

/** One line that turns another computer with an NVIDIA card into a helper of this site. */
const props = defineProps<{
  open: boolean
  /** A name nobody has taken yet. */
  suggested: string
  /** A computer that joined before and needs a new line; its old one stops working. */
  again: { id: string; name: string } | null
}>()
const emit = defineEmits<{ close: []; changed: [] }>()
const config = useRuntimeConfig()
const JOIN_SCRIPT =
  'https://raw.githubusercontent.com/henry753951/volleyball-analysis-engine/main/scripts/join.sh'
const name = ref('')
const token = ref('')
/** Where the models lie; only told to whoever may make a token. */
const modelsFrom = ref('')
const pending = ref(false)
const failed = ref('')
watch(
  () => props.open,
  open => {
    if (!open) return
    name.value = props.again?.name ?? props.suggested
    token.value = failed.value = ''
  },
  { immediate: true },
)
const line = computed(() => {
  const models = modelsFrom.value
  return [
    `curl -fsSL ${JOIN_SCRIPT} | bash -s --`,
    `--server ${location.origin}`,
    `--token ${token.value}`,
    ...(models ? [`--models-from ${models}`] : []),
  ].join(' ')
})
async function make() {
  if (pending.value || !name.value.trim()) return
  pending.value = true
  failed.value = ''
  try {
    const base = config.public.restBasePath
    const made = props.again
      ? await rotateAiWorkerToken(base, props.again.id)
      : await createAiWorkerToken(base, name.value.trim())
    token.value = made.token
    modelsFrom.value = made.models_from ?? ''
    emit('changed')
  } catch (cause) {
    console.warn('[join]', cause)
    failed.value =
      cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
        ? cause.message
        : '沒有成功，請再試一次。'
  } finally {
    pending.value = false
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(line.value)
    toast.success('已複製')
  } catch {
    toast.error('複製不了，請自己選取文字。')
  }
}
</script>

<template>
  <UiAnimatedModal
    :open="open"
    :title="again ? `重新加入「${again.name}」` : '加一台電腦'"
    @close="$emit('close')"
  >
    <form class="join" @submit.prevent="make">
      <template v-if="token">
        <p>在那台電腦的終端機貼上這一行，做完就會出現在這裡。</p>
        <code>{{ line }}</code>
        <p class="join__note">這一行只會顯示這一次，不要給別人。</p>
      </template>
      <template v-else>
        <p>那台電腦要有 NVIDIA 顯示卡、Linux 和 Docker。</p>
        <p v-if="again">會給你新的一行，舊的那一行馬上不能用。</p>
        <label v-else
          ><span class="field-label">給它一個名字</span
          ><input v-model="name" class="field" maxlength="64" autocomplete="off"
        /></label>
        <p v-if="failed" class="join__failed" role="alert">{{ failed }}</p>
      </template>
    </form>
    <template #footer>
      <template v-if="token">
        <UiButton variant="ghost" @click="$emit('close')">完成</UiButton>
        <UiButton @click="copy">複製這一行</UiButton>
      </template>
      <template v-else>
        <UiButton variant="ghost" @click="$emit('close')">取消</UiButton>
        <UiButton :loading="pending" :disabled="!name.trim()" @click="make">拿加入的指令</UiButton>
      </template>
    </template>
  </UiAnimatedModal>
</template>

<style scoped>
.join {
  display: grid;
  gap: var(--s4);
  padding: var(--s4);
  font-size: var(--text-md);
  line-height: var(--leading);
}
.join p {
  margin: 0;
}
.join__note {
  color: var(--text-2);
}
.join__failed {
  color: var(--bad);
}
.join code {
  padding: var(--s3);
  border-radius: var(--r2);
  background: var(--bg);
  font-size: var(--text-sm);
  line-height: 1.6;
  overflow-wrap: anywhere;
  user-select: all;
}
</style>
