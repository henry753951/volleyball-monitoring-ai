<script setup lang="ts">
import type { Anchor } from '~/utils/stage/stageLayout'

/** Holds one part of the big screen and stands wherever `stageLayout` finds room for it. */
const props = withDefaults(
  defineProps<{ places: readonly Anchor[]; order: number; smallest?: number; off?: boolean }>(),
  { smallest: 0.6 },
)
const root = useTemplateRef<HTMLElement>('root')
const id = useId()!
const { layout, part } = useStageLayout()
const size = shallowRef({ width: 0, height: 0 })
useStageSize(root, () => {
  // Without the scale of the window and of the layout itself.
  size.value = { width: root.value?.offsetWidth ?? 0, height: root.value?.offsetHeight ?? 0 }
})
watch(
  [size, () => props.places, () => props.order, () => props.smallest, () => props.off],
  () =>
    part(
      id,
      props.off
        ? null
        : {
            ...size.value,
            places: props.places,
            order: props.order,
            smallest: props.smallest,
          },
    ),
  { immediate: true },
)
const at = computed(() => layout?.placed.value.get(id))
// ResizeObserver supplies the coordinates after mount. Paint one frame *at*
// those coordinates before enabling moves, even after a hidden layout returns.
const stands = ref(false)
watch(
  () => !!at.value,
  (placed, _previous, cleanup) => {
    stands.value = false
    if (!placed) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (stands.value = true))
    })
    cleanup(() => cancelAnimationFrame(frame))
  },
  { immediate: true },
)
</script>

<template>
  <div
    ref="root"
    class="place"
    :class="{ stands }"
    :style="
      at
        ? { transform: `translate(${at.x}px, ${at.y}px) scale(${at.scale})` }
        : { visibility: 'hidden' }
    "
  >
    <slot />
  </div>
</template>

<style scoped>
.place {
  position: absolute;
  top: 0;
  left: 0;
  width: max-content;
  max-width: 1500px;
  transform-origin: 0 0;
}
.place.stands {
  transition:
    transform var(--board-in),
    opacity var(--layer);
}
</style>
