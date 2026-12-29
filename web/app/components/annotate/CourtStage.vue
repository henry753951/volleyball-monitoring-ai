<script setup lang="ts">
import { useElementSize, useEventListener, useRafFn } from '@vueuse/core'
import { computed, ref, shallowRef, useTemplateRef } from 'vue'
import type { CourtEditor } from '~/composables/annotate/useCourtEditor'
import { COURT_LINES, project, type Place } from '~/utils/court/courtFit'
import { drawCourtClose } from '~/utils/annotate/courtClose'
import { resolveVideoContentRect } from '~/utils/media/videoContentRect'

/**
 * The court over the picture, to be placed and corrected. The name of the point goes with the
 * pointer, and a glass shows what lies under it.
 */
const props = defineProps<{
  editor: CourtEditor
  video: HTMLVideoElement
  /** The picture is made smaller, so that points outside of it can be reached. */
  scale: number
}>()
const { editor } = props
const { handles, target, matrix, selected, searching, problem } = editor

const stage = useTemplateRef<HTMLElement>('stage')
const glass = useTemplateRef<HTMLCanvasElement>('glass')
const size = useElementSize(stage)
const picture = shallowRef({ width: 1920, height: 1080 })
const area = computed(() => {
  const whole = { x: 0, y: 0, width: size.width.value, height: size.height.value }
  const rect = resolveVideoContentRect(whole, picture.value.width, picture.value.height)
  const { scale } = props
  return {
    x: whole.width / 2 + (rect.x - whole.width / 2) * scale,
    y: whole.height / 2 + (rect.y - whole.height / 2) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  }
})
const onStage = (at: Place) => ({
  x: area.value.x + at.x * area.value.width,
  y: area.value.y + at.y * area.value.height,
})
const inShares = (at: Place) => ({
  x: (at.x - area.value.x) / area.value.width,
  y: (at.y - area.value.y) / area.value.height,
})
const lines = computed(() =>
  matrix.value
    ? COURT_LINES.flatMap(line => {
        const [from, to] = [project(matrix.value!, line.from), project(matrix.value!, line.to)]
        if (!from || !to) return []
        const [a, b] = [onStage(from), onStage(to)]
        return [{ name: line.name, a, b, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }]
      })
    : [],
)
/** While placing, what is there already is joined, so that a slip is seen at once. */
const joined = computed(() => {
  if (matrix.value) return ''
  const at = new Map(handles.value.map(item => [item.key, onStage(item.place)]))
  const ring = [
    'tl',
    't1',
    't2',
    't3',
    'tr',
    'r1',
    'r2',
    'r3',
    'br',
    'b3',
    'b2',
    'b1',
    'bl',
    'l3',
    'l2',
    'l1',
  ]
  return ring.flatMap(key => (at.has(key) ? [`${at.get(key)!.x},${at.get(key)!.y}`] : [])).join(' ')
})

const pointer = shallowRef<Place | null>(null)
const held = ref<{ key: string; offset: Place } | null>(null)
const where = (event: PointerEvent) => {
  const box = stage.value!.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}
function press(event: PointerEvent, key: string) {
  if (event.button) return
  const handle = handles.value.find(item => item.key === key)
  if (!handle || !stage.value) return
  const [at, now] = [onStage(handle.place), where(event)]
  held.value = { key, offset: { x: at.x - now.x, y: at.y - now.y } }
  editor.select(key)
  stage.value.setPointerCapture(event.pointerId)
  pointer.value = now
}
function move(event: PointerEvent) {
  pointer.value = where(event)
  if (!held.value) return
  const { key, offset } = held.value
  editor.move(key, inShares({ x: pointer.value.x + offset.x, y: pointer.value.y + offset.y }))
}
function release() {
  held.value = null
  editor.settle()
}
/** Placed when it is let go: until then the glass shows where it will be. */
let pressing = false
function pressStage(event: PointerEvent) {
  if (event.button) return
  pointer.value = where(event)
  pressing = Boolean(target.value)
  if (!pressing) editor.select(null)
}
function letGo(event: PointerEvent) {
  if (pressing && target.value) editor.place(inShares(where(event)))
  pressing = false
  release()
}

/** What the glass looks at: the point that is held, about to be placed, or chosen. */
const focus = computed(() => {
  if (target.value) return pointer.value
  const handle = handles.value.find(item => item.key === (held.value?.key ?? selected.value))
  return handle ? onStage(handle.place) : null
})
const label = computed(
  () => target.value?.name ?? handles.value.find(item => item.key === selected.value)?.name ?? '',
)
const LABEL = 16
const glassSize = computed(() => Math.round(Math.min(176, Math.max(104, size.height.value * 0.4))))
/** Beside the point, on the side where there is room, and never over it. */
const glassPlace = computed(() => {
  const at = focus.value
  if (!at) return null
  const [gap, wide] = [30, glassSize.value]
  const right = at.x + gap + wide < size.width.value
  const top = at.y - gap - wide
  return {
    left: `${right ? at.x + gap : at.x - gap - wide}px`,
    top: `${Math.min(Math.max(4, top), size.height.value - wide - LABEL - 4)}px`,
  }
})
useRafFn(() => {
  const { videoWidth: width, videoHeight: height } = props.video
  if (width && (picture.value.width !== width || picture.value.height !== height))
    picture.value = { width, height }
  if (glass.value && focus.value)
    drawCourtClose(glass.value, props.video, {
      at: inShares(focus.value),
      width: glassSize.value / area.value.width / 3.5,
      matrix: matrix.value,
      cross: true,
    })
})

useEventListener(
  'keydown',
  event => {
    const typing =
      event.target instanceof HTMLElement && event.target.closest('input, textarea, select')
    if (typing) return
    const done = (work: () => unknown) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      work()
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z')
      return done(editor.undo)
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Escape')
      return done(() => (selected.value ? editor.select(null) : editor.close()))
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (way && selected.value) {
      const step = event.shiftKey ? 10 : 1
      return done(() =>
        editor.nudge({
          x: (way[0]! * step) / picture.value.width,
          y: (way[1]! * step) / picture.value.height,
        }),
      )
    }
    // Playing and stepping help to find a free view; every other key of the page would mark a hit.
    if (way || event.key === ' ' || event.key === 'Tab' || event.key === 'Shift') return
    if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return
    done(() => undefined)
  },
  { capture: true },
)
useEventListener('keyup', event => event.key.startsWith('Arrow') && editor.settle())
</script>

<template>
  <div
    ref="stage"
    class="court-stage"
    :class="{ placing: target, holding: held }"
    data-court-editor
    @pointerdown="pressStage"
    @pointermove="move"
    @pointerup="letGo"
    @pointercancel="release"
    @pointerleave="held || (pointer = null)"
  >
    <svg aria-hidden="true">
      <polyline v-if="joined" class="joined" :points="joined" />
      <template v-for="(line, index) in lines" :key="index">
        <line class="under" :x1="line.a.x" :y1="line.a.y" :x2="line.b.x" :y2="line.b.y" />
        <line
          class="line"
          :class="{ odd: problem }"
          :x1="line.a.x"
          :y1="line.a.y"
          :x2="line.b.x"
          :y2="line.b.y"
        />
      </template>
      <text
        v-for="(line, index) in area.width > 620 ? lines.filter(item => item.name) : []"
        :key="`name-${index}`"
        :x="line.middle.x + 7"
        :y="line.middle.y"
      >
        {{ line.name }}
      </text>
    </svg>
    <button
      v-for="handle in handles"
      :key="handle.key"
      type="button"
      class="handle"
      :class="{ pinned: handle.pinned, chosen: handle.key === selected }"
      :style="{ left: `${onStage(handle.place).x}px`, top: `${onStage(handle.place).y}px` }"
      :aria-label="handle.name"
      :aria-pressed="handle.key === selected"
      @pointerdown.stop="press($event, handle.key)"
      @focus="target || editor.select(handle.key)"
    >
      <i /><span>{{ handle.name }}</span>
    </button>
    <figure v-if="glassPlace && label" class="glass" :style="glassPlace">
      <canvas ref="glass" :style="{ width: `${glassSize}px`, height: `${glassSize}px` }" />
      <figcaption>{{ label }}</figcaption>
    </figure>
    <p v-if="searching" class="searching" role="status"><i />模型找線中</p>
  </div>
</template>

<style scoped>
.court-stage {
  position: absolute;
  inset: 0;
  z-index: 12;
  overflow: hidden;
  touch-action: none;
  user-select: none;
}
.court-stage.placing {
  cursor: crosshair;
}
svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
/* Thin and bright, so that the painted line beside it can still be seen. */
.line {
  stroke: #d8ff3d;
  stroke-width: 1.5;
}
.line.odd {
  stroke: #ff6b57;
}
.under {
  stroke: #0009;
  stroke-width: 3.5;
}
.joined {
  fill: none;
  stroke: #d8ff3d;
  stroke-width: 1.5;
  stroke-dasharray: 5 5;
}
text {
  fill: #d8ff3d;
  font-size: 13px;
  font-weight: 600;
  paint-order: stroke;
  stroke: #000b;
  stroke-width: 3px;
}
.handle {
  position: absolute;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: grab;
  transform: translate(-50%, -50%);
}
.handle i {
  position: absolute;
  inset: 10px;
  border: 2px dashed #fffc;
  border-radius: 50%;
  box-shadow: 0 0 0 1px #0009;
  transition: inset var(--t-fast) var(--ease-out);
}
.handle.pinned i {
  border-style: solid;
  border-color: #fff;
}
.handle:hover i,
.handle.chosen i {
  inset: 7px;
  border-color: #ffb93d;
}
.handle:focus-visible {
  outline: 0;
}
.handle:focus-visible i {
  box-shadow: 0 0 0 3px #ffb93d80;
}
.handle span {
  position: absolute;
  z-index: 2;
  bottom: 100%;
  left: 50%;
  padding: 3px 8px;
  border-radius: 5px;
  background: #0b0d10e6;
  color: #fff;
  font-size: 13px;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%);
  white-space: nowrap;
}
.handle:hover:not(.chosen) span {
  opacity: 1;
}
.placing .handle,
.holding .handle {
  pointer-events: none;
}
.holding {
  cursor: grabbing;
}
.glass {
  position: absolute;
  z-index: 3;
  margin: 0;
  pointer-events: none;
}
.glass canvas {
  display: block;
  border: 2px solid #ffb93d;
  border-radius: 50%;
  background: #000;
  box-shadow: var(--lift-2);
}
figcaption {
  position: absolute;
  bottom: -14px;
  left: 50%;
  padding: 4px 12px;
  border-radius: 6px;
  background: #ffb93d;
  color: #17130a;
  font-size: 15px;
  font-weight: 700;
  transform: translateX(-50%);
  white-space: nowrap;
}
.searching {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 12px 18px;
  border-radius: 8px;
  background: #0b0d10e6;
  color: #fff;
  font-size: 16px;
  transform: translate(-50%, -50%);
}
.searching i {
  width: 16px;
  height: 16px;
  border: 2px solid #fff4;
  border-top-color: #fff;
  border-radius: 50%;
  animation: court-search 0.8s linear infinite;
}
@keyframes court-search {
  to {
    transform: rotate(1turn);
  }
}
</style>
