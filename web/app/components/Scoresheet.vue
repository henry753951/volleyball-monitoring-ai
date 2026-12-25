<script setup lang="ts">
import { isLongRally, type StagePoint } from '~/utils/stageHighlights'

/**
 * A set as the scorer writes it: one box per rally, holding the new score of the side that won
 * it. Home points sit high and away points low, so runs show up as steps.
 */
const props = defineProps<{
  points: readonly StagePoint[]
  /** Rallies that can be picked; the others are still being worked on. */
  enabled?: ReadonlySet<string>
  /** `faded` boxes are outside the filter and cannot be picked either. */
  state?: (rallyId: string) => Record<string, boolean>
}>()
const emit = defineEmits<{ pick: [rallyId: string] }>()
function describe(point: StagePoint) {
  return `第 ${point.ordinal} 回合，${point.home} 比 ${point.away}，${point.contacts} 次觸球`
}

const boxes = computed(() =>
  props.points.map(point => {
    const state = props.state?.(point.rallyId) ?? {}
    return {
      point,
      state,
      off: Boolean(state.faded) || (props.enabled ? !props.enabled.has(point.rallyId) : false),
    }
  }),
)

/** The sheet is one stop for the Tab key; the arrows walk through its boxes. */
const sheet = useTemplateRef<HTMLElement>('sheet')
const visited = ref<string | null>(null)
const stop = computed(() => {
  const open = boxes.value.filter(box => !box.off)
  return (
    open.find(box => box.point.rallyId === visited.value) ??
    open.find(box => box.state.current) ??
    open[0]
  )?.point.rallyId
})
function move(event: KeyboardEvent) {
  const from = (event.target as HTMLElement).closest('button')
  const buttons = [...(sheet.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
  const index = from ? buttons.indexOf(from) : -1
  if (!from || index < 0) return
  const { left, top } = from.getBoundingClientRect()
  /** The nearest box in the next line that has one. */
  const line = (direction: 1 | -1) => {
    const beyond = buttons
      .map(button => ({ button, box: button.getBoundingClientRect() }))
      .filter(item => (item.box.top - top) * direction > 1)
    const nearest = Math.min(...beyond.map(item => Math.abs(item.box.top - top)))
    return beyond
      .filter(item => Math.abs(item.box.top - top) < nearest + 1)
      .toSorted((one, two) => Math.abs(one.box.left - left) - Math.abs(two.box.left - left))[0]
      ?.button
  }
  const steps: Record<string, () => HTMLElement | undefined> = {
    ArrowRight: () => buttons[index + 1],
    ArrowLeft: () => buttons[index - 1],
    ArrowDown: () => line(1),
    ArrowUp: () => line(-1),
    Home: () => buttons[0],
    End: () => buttons.at(-1),
  }
  const next = steps[event.key]?.()
  if (!next) return
  event.preventDefault()
  next.focus()
}
</script>

<template>
  <ol ref="sheet" class="sheet" @keydown="move">
    <li v-for="{ point, state: marks, off } in boxes" :key="point.rallyId">
      <button
        type="button"
        :class="[point.winner ?? 'open', marks]"
        :disabled="off"
        :tabindex="point.rallyId === stop ? 0 : -1"
        :aria-label="describe(point)"
        :aria-current="marks.current || undefined"
        @focus="visited = point.rallyId"
        @click="emit('pick', point.rallyId)"
      >
        <b>{{ point.winner ? point[point.winner] : '?' }}</b>
        <small>{{ point.ordinal }}</small>
        <i v-if="isLongRally(point)" />
      </button>
    </li>
  </ol>
</template>

<style scoped>
.sheet {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--sheet-box, 46px), 1fr));
  gap: 6px 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.sheet button {
  position: relative;
  width: 100%;
  min-width: 0;
  height: 64px;
  display: block;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: var(--r1);
  background: var(--surface);
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease-out,
    opacity var(--t-fast) ease-out;
}
.sheet button:active:not(:disabled) {
  background: var(--surface-3);
}
.sheet button::before {
  position: absolute;
  right: 0;
  left: 0;
  height: 3px;
  background: var(--kit, transparent);
  content: '';
}
.sheet button.home {
  --kit: var(--home);
}
.sheet button.away {
  --kit: var(--away);
}
.sheet button.home::before {
  top: 0;
}
.sheet button.away::before {
  bottom: 0;
}
@media (hover: hover) {
  .sheet button:hover:not(:disabled) {
    background: var(--hover);
  }
}
.sheet button.next {
  background: color-mix(in srgb, var(--next) 14%, var(--surface));
  box-shadow: inset 0 0 0 2px var(--next);
}
.sheet button.air {
  background: color-mix(in srgb, var(--onair) 16%, var(--surface));
  box-shadow: inset 0 0 0 2px var(--onair);
}
.sheet button.current {
  box-shadow: inset 0 0 0 2px currentColor;
}
.sheet button:disabled {
  opacity: 0.35;
  cursor: default;
}
.sheet button.faded:disabled {
  opacity: 0.26;
}
.sheet button:focus-visible {
  outline-offset: -2px;
}
.sheet b {
  position: absolute;
  right: 0;
  left: 0;
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1;
  text-align: center;
}
.sheet .home b {
  top: 12px;
}
.sheet .away b {
  bottom: 12px;
}
.sheet .open b {
  top: 23px;
}
.sheet small {
  position: absolute;
  right: 0;
  left: 0;
  color: var(--text-2);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1;
  text-align: center;
}
.sheet .home small,
.sheet .open small {
  bottom: 9px;
}
.sheet .away small {
  top: 9px;
}
.sheet i {
  position: absolute;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ball);
  box-shadow: 0 0 0 1px #0b0d1040;
}
.sheet .home i {
  bottom: 11px;
}
.sheet .away i {
  top: 11px;
}
</style>
