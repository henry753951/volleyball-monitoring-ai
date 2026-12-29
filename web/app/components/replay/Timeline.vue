<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { hitVar } from '~/utils/replay/hitColors'
import { formatClock, type ReplayClock } from '~/utils/replay/replayClock'
import { personLabel, touchIndexAt, type ReplayTouch } from '~/utils/replay/replayTouches'

/** The time of the rally with its touches. The line moves by transform; only marks are rendered. */
const props = defineProps<{ clock: ReplayClock; duration: number; touches: ReplayTouch[] }>()
const emit = defineEmits<{ seek: [seconds: number]; pick: [touch: ReplayTouch] }>()

const TAP = 44
const track = useTemplateRef<HTMLElement>('track')
const fill = useTemplateRef<HTMLElement>('fill')
const knob = useTemplateRef<HTMLElement>('knob')
const width = ref(0)
/** So little room that the words of all touches would be a row of noise. */
const tight = computed(() => width.value > 0 && width.value < 340)
const second = computed(() => Math.floor(props.clock.seconds.value))
const active = computed(() => touchIndexAt(props.touches, props.clock.frame.value))

const share = (seconds: number) =>
  props.duration > 0 ? Math.max(0, Math.min(1, seconds / props.duration)) : 0
/** Marks that lie close share the room between them, so a finger gets the one it touches. */
const marks = computed(() => {
  const at = props.touches.map(touch => share(touch.seconds) * width.value)
  let labelEnd = -Infinity
  return props.touches.map((touch, index) => {
    const x = at[index]!
    const left = Math.max(x - TAP / 2, index ? (at[index - 1]! + x) / 2 : -Infinity)
    const right = Math.min(x + TAP / 2, index < at.length - 1 ? (at[index + 1]! + x) / 2 : Infinity)
    // Two Chinese characters need about 28 px.
    const half = touch.label.length * 7 + 1
    const labelled = x - half > labelEnd + 6
    if (labelled) labelEnd = x + half
    return { touch, x, left, width: Math.max(12, right - left), labelled }
  })
})

function place() {
  const now = share(props.clock.seconds.value)
  if (fill.value) fill.value.style.transform = `scaleX(${now})`
  if (knob.value) knob.value.style.transform = `translateX(${now * width.value}px)`
}
watch(() => props.clock.seconds.value, place, { flush: 'sync' })
watch([width, () => props.duration], place, { flush: 'post' })

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!track.value) return
  width.value = track.value.clientWidth
  place()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => entry && (width.value = entry.contentRect.width))
  observer.observe(track.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section class="replay-timeline" :class="{ tight }" aria-label="擊球時間線">
    <time>{{ formatClock(second) }}</time>
    <div ref="track" class="replay-timeline__track">
      <div class="replay-timeline__line"><i ref="fill" /></div>
      <span ref="knob" class="replay-timeline__knob" />
      <input
        type="range"
        min="0"
        :max="Math.max(duration, 0.001)"
        step="0.01"
        :value="second"
        :aria-valuetext="`${formatClock(second)}，共 ${formatClock(duration)}`"
        aria-label="影片進度"
        @keydown.left.prevent.stop="emit('seek', clock.seconds.value - 1)"
        @keydown.right.prevent.stop="emit('seek', clock.seconds.value + 1)"
        @input="emit('seek', Number(($event.target as HTMLInputElement).value))"
      />
      <button
        v-for="mark in marks"
        :key="mark.touch.id"
        type="button"
        class="replay-timeline__mark"
        :class="{ 'is-now': mark.touch.index === active, 'is-past': mark.touch.index < active }"
        :style="{
          left: `${mark.left}px`,
          width: `${mark.width}px`,
          '--mark': `${mark.x - mark.left}px`,
          '--hit': hitVar(mark.touch.group),
        }"
        :aria-label="
          [mark.touch.label, personLabel(mark.touch.person), formatClock(mark.touch.seconds)]
            .filter(Boolean)
            .join('，')
        "
        @click="emit('pick', mark.touch)"
      >
        <span v-if="tight ? mark.touch.index === active : mark.labelled">{{
          mark.touch.label
        }}</span
        ><i />
      </button>
    </div>
    <time class="is-end">{{ formatClock(duration) }}</time>
  </section>
</template>

<style scoped>
.replay-timeline {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 40px;
  align-items: end;
  gap: var(--s3);
  padding: 0 var(--s4);
}
.replay-timeline time {
  height: var(--tap);
  display: grid;
  align-items: center;
  font-family: var(--figures);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.replay-timeline .is-end {
  color: var(--text-2);
  text-align: right;
}
/* The line lies in the middle of the lower 44 px, the words of the touches above it. */
.replay-timeline__track {
  position: relative;
  height: 60px;
}
.replay-timeline__line {
  position: absolute;
  right: 0;
  bottom: 20px;
  left: 0;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--surface-3);
}
.replay-timeline__line i {
  width: 100%;
  height: 100%;
  display: block;
  background: var(--fill);
  transform: scaleX(0);
  transform-origin: 0 50%;
}
.replay-timeline__knob {
  position: absolute;
  bottom: 14px;
  left: -2px;
  z-index: 2;
  width: 4px;
  height: 16px;
  border-radius: 2px;
  background: var(--fill);
  pointer-events: none;
}
.replay-timeline__track input {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  height: var(--tap);
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.replay-timeline__track input:focus-visible ~ .replay-timeline__knob,
.replay-timeline__track:has(input:focus-visible) .replay-timeline__knob {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
}
.replay-timeline__mark {
  position: absolute;
  bottom: 0;
  height: 60px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  cursor: pointer;
}
.replay-timeline__mark i {
  position: absolute;
  bottom: 16px;
  left: var(--mark);
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--hit);
  box-shadow: 0 0 0 3px var(--bg);
  transform: translateX(-50%);
  transition: transform var(--t-fast) var(--ease-out);
}
.replay-timeline__mark span {
  position: absolute;
  top: 3px;
  left: var(--mark);
  font-size: var(--text-sm);
  line-height: 1.5;
  transform: translateX(-50%);
  white-space: nowrap;
}
.replay-timeline__mark.is-now {
  color: var(--text);
}
.replay-timeline__mark.is-now span {
  font-weight: var(--weight-strong);
}
.replay-timeline__mark.is-now i {
  transform: translateX(-50%) scale(1.3);
}
.replay-timeline__mark:focus-visible {
  outline-offset: -2px;
}
.tight {
  grid-template-columns: 32px minmax(0, 1fr) 32px;
  gap: var(--s2);
}
.tight .replay-timeline__track,
.tight .replay-timeline__mark {
  height: 52px;
}
.tight time {
  font-size: var(--text-sm);
}
.tight .replay-timeline__mark i {
  bottom: 17px;
  width: 9px;
  height: 9px;
  box-shadow: 0 0 0 1.5px var(--bg);
}
.tight .replay-timeline__mark.is-now i {
  z-index: 1;
  transform: translateX(-50%) scale(1.6);
}
.tight .replay-timeline__mark span {
  top: 0;
  color: var(--text);
}
</style>
