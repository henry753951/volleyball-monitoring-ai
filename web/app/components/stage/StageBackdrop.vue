<script setup lang="ts">
/**
 * The arena behind the boards: the picture that was just on screen, out of focus. A tiny copy is
 * enough, and it is only made while a board shows it.
 */
const props = defineProps<{
  /** The picture on screen, or the one that was there last. */
  picture: () => CanvasImageSource | null
  /** A board is on screen, so the copy can be seen. */
  visible: boolean
  /** Keep the last copy: for a preview, or on a busy computer. */
  frozen?: boolean
}>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const EVERY_MS = 160
let timer: ReturnType<typeof setInterval> | undefined
let lastTime = -1

function copy() {
  const picture = props.picture()
  const target = canvas.value?.getContext('2d')
  if (!picture || !target) return
  if (picture instanceof HTMLVideoElement) {
    if (picture.currentTime === lastTime) return
    lastTime = picture.currentTime
  }
  target.drawImage(picture, 0, 0, 96, 54)
}
watch(
  () => props.visible && !props.frozen,
  moving => {
    clearInterval(timer)
    if (moving) timer = setInterval(copy, EVERY_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(timer))
/** Called when a picture starts to leave, so the board opens on what was just seen. */
function refresh() {
  lastTime = -1
  copy()
}
defineExpose({ refresh })
</script>

<template>
  <div class="backdrop" :class="{ covered: !visible }">
    <canvas ref="canvas" width="96" height="54" />
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0, #2b3038, #0b0d10 70%);
}
.backdrop.covered canvas {
  visibility: hidden;
}
/* Blurred while it is small and enlarged afterwards: a blur of the full picture is far slower. */
.backdrop canvas {
  position: absolute;
  top: -40px;
  left: -40px;
  width: 96px;
  height: 54px;
  filter: blur(1.6px) saturate(0.85);
  transform: scale(20.9, 21.5);
  transform-origin: 0 0;
  will-change: transform;
}
.backdrop::after {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(#0b0d10a6, #0b0d10c7 50%, #0b0d10f0),
    radial-gradient(80% 85% at 50% 30%, transparent, #0b0d1099);
  content: '';
}
</style>
