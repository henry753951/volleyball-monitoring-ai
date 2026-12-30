<script setup lang="ts">
import { LoaderCircle, Trash2 } from 'lucide-vue-next'
import { onClickOutside } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { GraphQLRequestError, createGraphQLTransport } from '~/lib/app/coreDomain'
import { createCoachDomainClient } from '~/lib/coach/coachDomain'

/** Takes a rally out of the match where it is listed. The second press does it, in the same place. */
const props = defineProps<{ rallyId: string; name: string }>()
const emit = defineEmits<{ removed: [] }>()
const root = useTemplateRef<HTMLElement>('root')
const sure = ref(false)
const busy = ref(false)
onClickOutside(root, () => (sure.value = false))

async function press() {
  if (busy.value) return
  if (!sure.value) {
    sure.value = true
    return
  }
  busy.value = true
  try {
    await createCoachDomainClient(createGraphQLTransport('/graphql')).deleteRally(props.rallyId)
    emit('removed')
  } catch (cause) {
    // Somebody else was faster.
    if (cause instanceof GraphQLRequestError && cause.code === 'NOT_FOUND') return emit('removed')
    console.warn('[remove]', cause)
    toast.error('沒有刪除成功，請再試一次')
  } finally {
    busy.value = false
    sure.value = false
  }
}
</script>

<template>
  <div ref="root" class="remove" :class="{ sure }">
    <button
      type="button"
      :aria-label="sure ? `確定刪除${name}` : `刪除${name}`"
      :title="sure ? undefined : '刪除這球'"
      :disabled="busy"
      @click="press"
      @keydown.esc.stop="sure = false"
    >
      <LoaderCircle v-if="busy" :size="17" class="turning" aria-hidden="true" />
      <template v-else-if="sure">刪除</template>
      <Trash2 v-else :size="17" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.remove {
  width: 34px;
  display: grid;
}
button {
  min-height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.sure button {
  margin: 6px 4px 6px 0;
  min-height: 0;
  border-radius: var(--r1);
  background: var(--onair);
  color: #fff;
}
button:focus-visible {
  outline-offset: -2px;
}
@media (hover: hover) {
  .remove:not(.sure) button:hover {
    color: var(--text);
  }
}
.turning {
  animation: turn 0.9s linear infinite;
}
@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}
</style>
