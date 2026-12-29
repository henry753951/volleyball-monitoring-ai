<script setup lang="ts">
import { BOARD } from '~/lib/stage/stageMotion'

/** A figure of a board: it runs up in turn with the others, and just stands in a small picture. */
defineProps<{ to: number; at?: number; suffix?: string; still?: boolean }>()
</script>

<template>
  <span v-if="still">{{ to }}{{ suffix }}</span>
  <BitsCountUp
    v-else
    :to="to"
    :suffix="suffix"
    :delay="BOARD.inDelay + (at ?? 0) * BOARD.step"
    :duration="BOARD.count"
  />
</template>
