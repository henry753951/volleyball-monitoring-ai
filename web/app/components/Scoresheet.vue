<script setup lang="ts">
import { isLongRally, type StagePoint } from '~/utils/stageHighlights'

/**
 * A set as a row of boxes, one per rally: the score after it and which rally it was. The winner's
 * number is bright and the bar has the winner's colour, on top for home and below for away.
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
        <b v-if="point.winner"
          ><span class="h">{{ point.home }}</span
          >:<span class="a">{{ point.away }}</span></b
        >
        <b v-else class="open">未知</b>
        <small>第 {{ point.ordinal }} 球</small>
        <small v-if="isLongRally(point)" class="long">長回合</small>
      </button>
    </li>
  </ol>
</template>

<style scoped>
.sheet {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--sheet-box, 68px), 1fr));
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
  display: block;
  color: var(--text-3, var(--text-2));
  font-family: var(--figures);
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-figure);
  line-height: 1.15;
  text-align: center;
}
.sheet .home .h,
.sheet .away .a {
  color: var(--text);
}
.sheet b.open {
  font-family: inherit;
  font-size: var(--text-md);
  font-weight: 500;
}
.sheet small {
  display: block;
  color: var(--text-2);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  text-align: center;
  white-space: nowrap;
}
.sheet .long {
  color: var(--ball);
}
</style>
