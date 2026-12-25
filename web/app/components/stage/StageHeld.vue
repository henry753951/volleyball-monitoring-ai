<script setup lang="ts">
/**
 * Keeps the last picture of a video in front of it while it jumps to another place. A player has
 * nothing to show in that moment, and Safari shows black.
 */
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const held = ref(false)
const LONGEST_MS = 2_500
let turn = 0
function hold(video: HTMLVideoElement | null) {
  const context = canvas.value?.getContext('2d')
  if (!video || !context) return
  // While it still jumps, the picture from before the first jump is the right one.
  if (video.readyState >= 2 && !video.seeking && video.videoWidth) {
    context.canvas.width = Math.min(1_280, video.videoWidth)
    context.canvas.height = Math.round(
      (context.canvas.width / video.videoWidth) * video.videoHeight,
    )
    context.drawImage(video, 0, 0, context.canvas.width, context.canvas.height)
    held.value = true
  }
  if (!held.value) return
  const mine = ++turn
  const release = () => {
    if (mine === turn) held.value = false
  }
  video.addEventListener(
    'seeked',
    () => {
      if (typeof video.requestVideoFrameCallback === 'function')
        video.requestVideoFrameCallback(release)
      else requestAnimationFrame(() => requestAnimationFrame(release))
      // A video that stands still may not report a new picture.
      setTimeout(release, 180)
    },
    { once: true },
  )
  setTimeout(release, LONGEST_MS)
}
defineExpose({ hold })
</script>

<template>
  <canvas ref="canvas" class="held" :class="{ on: held, off: !held }" aria-hidden="true" />
</template>

<style scoped>
.held {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  visibility: hidden;
}
.held.on {
  visibility: inherit;
}
</style>
