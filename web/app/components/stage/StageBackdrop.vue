<script setup lang="ts">
/**
 * The arena behind the boards: the picture that was just on screen, out of focus. A tiny copy
 * is enough for that and costs next to nothing.
 */
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const root = useTemplateRef<HTMLElement>('root')
const EVERY_MS = 120
let timer: ReturnType<typeof setInterval> | undefined

function copy() {
  const videos = root.value?.parentElement?.querySelectorAll('video') ?? []
  const picture = [...videos].findLast(video => video.readyState >= 2 && video.videoWidth > 0)
  const target = canvas.value?.getContext('2d')
  if (picture && target) target.drawImage(picture, 0, 0, 96, 54)
}
onMounted(() => (timer = setInterval(copy, EVERY_MS)))
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div ref="root" class="backdrop">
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
.backdrop canvas {
  position: absolute;
  inset: -60px;
  width: calc(100% + 120px);
  height: calc(100% + 120px);
  filter: blur(30px) saturate(0.85);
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
