<script setup lang="ts">
import { inject } from 'vue'
import { STAGE_JUMP, type StageScene } from '~/lib/stage/stageLink'

/**
 * Something on a board that has a picture of its own: the rally of a speed, the reel of a player.
 * On the desk a press puts that on air; for the audience it is plain text.
 */
defineProps<{ to: StageScene | null; what?: string }>()
const jump = inject(STAGE_JUMP, null)
</script>

<template>
  <button v-if="jump && to" type="button" class="jump" :title="what" @click.stop="jump(to)">
    <slot />
  </button>
  <span v-else class="jump"><slot /></span>
</template>

<style scoped>
button {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-align: inherit;
  cursor: pointer;
  transition: filter 0.12s;
}
button:hover {
  filter: brightness(1.45);
}
button:active {
  filter: brightness(0.85);
}
button:focus-visible {
  outline: 5px solid #fff;
  outline-offset: 6px;
}
</style>
