<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'

/** What is seldom asked for. It opens in place, below what matters. */
const open = defineModel<boolean>('open', { default: false })
const body = useTemplateRef<HTMLElement>('body')
async function toggle() {
  const opening = !open.value
  open.value = opening
  if (!opening) return
  await nextTick()
  body.value?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
}
</script>

<template>
  <section class="more" :class="{ open }">
    <button type="button" :aria-expanded="open" @click="toggle">
      {{ open ? '收起' : '更多' }}<ChevronDown :size="20" aria-hidden="true" />
    </button>
    <Transition name="more">
      <div v-if="open" ref="body" class="more__body"><slot /></div>
    </Transition>
  </section>
</template>

<style scoped>
.more {
  margin-top: var(--s5);
  border-top: 1px solid var(--line);
}
.more > button {
  width: 100%;
  min-height: var(--row);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.more > button:active {
  background: var(--surface);
}
.more svg {
  transition: transform var(--t-base) var(--ease-out);
}
.more.open > button svg {
  transform: rotate(180deg);
}
.more__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s6);
  padding: var(--s3) 0 var(--s5);
}
.more-enter-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}
.more-leave-active {
  transition: opacity var(--t-press) var(--ease-in);
}
.more-enter-from {
  opacity: 0;
  transform: translateY(-10px);
}
.more-leave-to {
  opacity: 0;
}
</style>
