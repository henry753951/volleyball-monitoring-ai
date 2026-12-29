<script setup lang="ts">
import type { StagePictureMessage } from '~/lib/stage/stageLink'

/** The small copy of what the big screen shows, for the director's monitors. */
const props = defineProps<{ picture: StagePictureMessage | null }>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
let newest = 0

async function paint() {
  const { picture } = props
  if (!picture) return
  const mine = ++newest
  const image = await createImageBitmap(new Blob([picture.jpeg], { type: 'image/jpeg' })).catch(
    () => null,
  )
  const element = canvas.value
  if (image && element && mine === newest) {
    if (element.width !== image.width) element.width = image.width
    if (element.height !== image.height) element.height = image.height
    element.getContext('2d')?.drawImage(image, 0, 0)
  }
  image?.close()
}
watch(() => props.picture, paint)
onMounted(paint)
defineExpose({ canvas })
</script>

<template>
  <div class="picture">
    <canvas v-show="picture" ref="canvas" width="480" height="270" />
    <p v-if="!picture">比賽畫面</p>
  </div>
</template>

<style scoped>
.picture,
.picture canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.picture canvas {
  object-fit: cover;
}
.picture p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--mist);
  font-size: 64px;
  font-weight: 600;
}
</style>
