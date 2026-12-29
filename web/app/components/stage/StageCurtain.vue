<script setup lang="ts">
import { animate } from 'motion-v'
import { curve, FOCUS, prefersStill, secondsFor, STAGE_WIDTH, WIPE } from '~/lib/stage/stageMotion'

/**
 * Holds one picture. It reaches the screen in two ways: a thin line draws it over the previous
 * one, or it comes up in front of the blurred arena and goes back. Every move starts from where
 * the picture is now, so a scene can be changed at any moment without a jump.
 *
 * The moves are written straight to the elements and use only transforms and opacity: the video
 * is never clipped, filtered or painted again.
 */
const props = defineProps<{ hidden?: boolean; still?: boolean }>()

provideStageScope()
const root = useTemplateRef<HTMLElement>('root')
const box = useTemplateRef<HTMLElement>('box')
const content = useTemplateRef<HTMLElement>('content')
const line = useTemplateRef<HTMLElement>('line')

/* What is visible: the part between `start` and `end`, at the strength `shown`. */
let start = 0
let end = STAGE_WIDTH
let shown = props.hidden ? 0 : 1

function paint() {
  if (!root.value || !box.value || !content.value || !line.value) return
  const open = end - start
  root.value.classList.toggle('hidden', open < 0.5 || shown < 0.004)
  box.value.style.opacity = String(shown)
  // A window that slides over a picture that stands still.
  const shift = start > 0.5 ? start : end - STAGE_WIDTH
  box.value.style.transform = `translateX(${shift}px)`
  content.value.style.transform = `translateX(${-shift}px)`
  // Closing from the left before the line of the opening has arrived on the right.
  const cut = start > 0.5 && end < STAGE_WIDTH - 0.5
  box.value.style.clipPath = cut ? `inset(0 ${STAGE_WIDTH - open}px 0 0)` : ''
  const edge = [start, end].find(at => at > 0.5 && at < STAGE_WIDTH - 0.5)
  line.value.style.visibility = edge === undefined || open < 0.5 ? 'hidden' : 'inherit'
  line.value.style.opacity = String(shown)
  if (edge !== undefined) line.value.style.transform = `translateX(${edge}px)`
}

type Part = 'start' | 'end' | 'shown'
const moves = new Map<Part, { stop: () => void }>()
function move(
  part: Part,
  to: number,
  timing: { s: number; ease: readonly [number, number, number, number] },
  onStep?: (at: number) => void,
) {
  moves.get(part)?.stop()
  const from = part === 'start' ? start : part === 'end' ? end : shown
  const full = part === 'shown' ? 1 : STAGE_WIDTH
  const put = (value: number) => {
    if (part === 'start') start = value
    else if (part === 'end') end = value
    else shown = value
    paint()
    onStep?.(value)
  }
  return new Promise<void>(resolve => {
    const done = () => {
      moves.delete(part)
      resolve()
    }
    if (from === to || props.still || prefersStill()) {
      put(to)
      done()
      return
    }
    const running = animate(from, to, {
      duration: secondsFor(timing.s, (to - from) / full),
      ease: curve(timing.ease),
      onUpdate: put,
      onComplete: () => {
        put(to)
        done()
      },
    })
    moves.set(part, {
      stop: () => {
        running.stop()
        done()
      },
    })
  })
}

/** The line runs from left to right and leaves this picture behind it. */
function wipeIn(onEdge?: (x: number) => void) {
  moves.get('shown')?.stop()
  moves.get('start')?.stop()
  if (shown < 0.004 || end <= start) end = 0
  shown = 1
  start = 0
  return move('end', STAGE_WIDTH, WIPE, onEdge)
}
/** The line runs from left to right and takes this picture away. */
function wipeOut(onEdge?: (x: number) => void) {
  return move('start', STAGE_WIDTH, WIPE, onEdge)
}
function fade(to: 0 | 1) {
  // From nothing, the whole picture comes up.
  if (to === 1 && shown < 0.004) {
    moves.get('start')?.stop()
    moves.get('end')?.stop()
    start = 0
    end = STAGE_WIDTH
  }
  return move('shown', to, FOCUS)
}
/** Shows or hides it at once; only for a picture that something else covers. */
function set(to: 0 | 1) {
  for (const part of ['start', 'end', 'shown'] as const) moves.get(part)?.stop()
  start = 0
  end = STAGE_WIDTH
  shown = to
  paint()
}
const covers = () => shown > 0.996 && start < 0.5 && end > STAGE_WIDTH - 0.5
const visible = () => shown > 0.004 && end - start > 0.5
/** How much of the screen this picture takes now. */
const share = () => (shown * Math.max(0, end - start)) / STAGE_WIDTH

onMounted(paint)
onBeforeUnmount(() => {
  for (const running of moves.values()) running.stop()
})
defineExpose({ wipeIn, wipeOut, fade, set, covers, visible, share, root })
</script>

<template>
  <div ref="root" class="curtain">
    <div ref="box" class="curtain__box">
      <div ref="content" class="curtain__content"><slot /></div>
    </div>
    <i ref="line" />
  </div>
</template>

<style scoped>
.curtain,
.curtain__box,
.curtain__content {
  position: absolute;
  inset: 0;
}
.curtain__box {
  overflow: hidden;
  will-change: transform, opacity;
}
.curtain__content {
  will-change: transform;
}
.curtain.hidden {
  visibility: hidden;
}
.curtain > i {
  position: absolute;
  top: 0;
  left: -2px;
  width: 4px;
  height: 100%;
  background: #fff;
  box-shadow: 0 0 40px 10px #00000073;
  visibility: hidden;
  will-change: transform;
}
</style>
