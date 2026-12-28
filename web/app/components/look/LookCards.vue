<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { computed } from 'vue'
import type { LookState } from '~/composables/useLook'
import { OWN, scenarioNames, type LookName } from '~/utils/scenarios'
import LookThumb from './LookThumb.vue'

/** The scenarios as pictures. One press sets everything a scenario stands for. */
const props = defineProps<{
  state: LookState
  /** In one row with other controls. */
  dense?: boolean
  /** Names only: the pictures are folded away. */
  folded?: boolean
  disabled?: boolean
  /** One key for each card. */
  shortcuts?: string
}>()
const cards = computed(() => {
  const { active, look, own, lookOf } = props.state
  const names: LookName[] = [
    ...scenarioNames,
    ...(props.dense && !own.value ? [] : [OWN]),
  ] as LookName[]
  return names.map((name, index) => {
    const chosen = look.value.layers.on && active.value.name === name
    const value = lookOf(name)
    return {
      name,
      chosen,
      adapted: chosen && active.value.adapted,
      empty: !value,
      // What is really set, also after a change by hand.
      look: (chosen ? look.value : value) ?? look.value,
      shortcut: props.shortcuts?.[index],
    }
  })
})
</script>

<template>
  <div class="look-cards" :class="{ dense, folded }" role="group" aria-label="情境">
    <button
      v-for="card in cards"
      :key="card.name"
      type="button"
      :class="{ empty: card.empty }"
      :disabled="disabled"
      :aria-label="card.empty ? '存成我的' : card.name"
      :aria-description="card.adapted ? '已調整' : undefined"
      :aria-pressed="card.chosen"
      :aria-keyshortcuts="card.empty ? undefined : card.shortcut"
      @click="card.empty ? state.saveOwn() : state.pick(card.name)"
    >
      <span class="look-cards__picture"
        ><Plus v-if="card.empty" :size="20" /><LookThumb
          v-else
          :look="card.look"
          :scope="state.scope"
      /></span>
      <span class="look-cards__name">{{ card.name }}<i :class="{ on: card.adapted }" /></span>
    </button>
  </div>
</template>

<style scoped>
.look-cards {
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
button {
  min-width: 0;
  display: grid;
  gap: 3px;
  padding: 3px 3px 4px;
  border: 0;
  border-radius: 8px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  color: var(--text-2);
  font: inherit;
  font-size: var(--text-sm);
  line-height: 1.3;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease-out,
    box-shadow var(--t-fast) ease-out,
    color var(--t-fast) ease-out;
}
button:hover:not(:disabled) {
  background: var(--surface-2);
  color: var(--text);
}
button[aria-pressed='true'] {
  background: var(--chosen);
  box-shadow: inset 0 0 0 2px var(--text);
  color: var(--text);
  font-weight: var(--weight-strong);
}
button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}
button:active:not(:disabled) {
  transform: translateY(1px);
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
.look-cards__picture {
  aspect-ratio: 96 / 54;
  display: grid;
  place-items: center;
}
.empty {
  background: none;
  box-shadow: none;
  outline: 1px dashed var(--line-2);
  outline-offset: -1px;
}
.look-cards__name {
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}
/* Changed by hand. It takes no room of its own, so the name never moves. */
i {
  width: 6px;
  height: 6px;
  flex: none;
  margin: 0 -10px 0 4px;
  border-radius: 50%;
  background: var(--warn);
  transform: scale(0);
  transition: transform var(--t-base) var(--ease-out);
}
i.on {
  transform: scale(1);
}
.dense {
  display: flex;
  gap: 4px;
}
.dense button {
  height: 40px;
  grid-template-columns: 50px auto;
  align-items: center;
  gap: 7px;
  padding: 0 13px 0 5px;
}
@container (max-width: 960px) {
  .dense button {
    grid-template-columns: auto;
    padding-inline: 13px;
  }
  .dense .look-cards__picture {
    display: none;
  }
}
/* The pictures fold away and come back; the cards keep their places and only change their height. */
.look-cards:not(.dense) .look-cards__picture {
  max-height: 90px;
  overflow: hidden;
  transition:
    max-height 320ms var(--ease-move),
    opacity 220ms var(--ease-out),
    transform 320ms var(--ease-move);
}
.look-cards:not(.dense) button {
  min-height: 34px;
  align-content: center;
  transition:
    gap 320ms var(--ease-move),
    padding 320ms var(--ease-move),
    background-color var(--t-fast) ease-out,
    box-shadow var(--t-fast) ease-out,
    color var(--t-fast) ease-out;
}
.look-cards.folded:not(.dense) .look-cards__picture {
  max-height: 0;
  opacity: 0;
  transform: scale(0.86);
}
.look-cards.folded:not(.dense) button {
  gap: 0;
  padding-block: 3px;
}
@media (max-height: 740px) and (min-width: 901px) {
  .look-cards:not(.dense) .look-cards__picture {
    max-height: 0;
    opacity: 0;
  }
  .look-cards:not(.dense) button {
    gap: 0;
  }
}
@media (pointer: coarse) {
  .dense button {
    height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .look-cards:not(.dense) .look-cards__picture,
  .look-cards:not(.dense) button,
  button,
  i {
    transition: none;
  }
}
</style>
