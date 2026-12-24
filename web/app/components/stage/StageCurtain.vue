<script setup lang="ts">
import { animate } from 'motion-v'
import { MOVE_EASE, MOVE_S, prefersStill, STAGE_WIDTH } from '~/lib/stageMotion'

/**
 * Holds one picture. A picture reaches the screen in two ways: a thin line draws it over the
 * previous one, or the camera pulls focus from it to the board in front and back again.
 */
export type Opening = readonly [start: number, end: number]

const props = defineProps<{ initial: Opening; blurred?: boolean; still?: boolean }>()
const opening = shallowRef<Opening>(props.initial)
const focus = ref(props.blurred ? 0 : 1)
let running: ReturnType<typeof animate> | null = null
let settle: (() => void) | null = null

function finish() {
  running?.stop()
  settle?.()
}
function play(update: (at: number) => void): Promise<void> {
  finish()
  if (props.still || prefersStill()) {
    update(1)
    return Promise.resolve()
  }
  update(0)
  return new Promise(resolve => {
    settle = () => {
      settle = null
      running = null
      update(1)
      resolve()
    }
    running = animate(0, 1, {
      duration: MOVE_S,
      ease: MOVE_EASE,
      onUpdate: update,
      onComplete: () => settle?.(),
    })
  })
}
function move(from: Opening, to: Opening) {
  focus.value = 1
  return play(at => {
    opening.value = [from[0] + (to[0] - from[0]) * at, from[1] + (to[1] - from[1]) * at]
  })
}
function pull(from: 0 | 1, to: 0 | 1) {
  opening.value = props.initial[1] > props.initial[0] ? props.initial : [0, STAGE_WIDTH]
  return play(at => {
    focus.value = from + (to - from) * at
  })
}
function set(value: 0 | 1) {
  finish()
  focus.value = value
}
onBeforeUnmount(finish)
defineExpose({ move, pull, set, finish })

const look = computed(() => {
  const [start, end] = opening.value
  const soft = 1 - focus.value
  return {
    clipPath: `inset(0 ${STAGE_WIDTH - end}px 0 ${start}px)`,
    opacity: Math.min(1, focus.value * 1.6),
    transform: soft ? `scale(${1 + soft * 0.05})` : 'none',
    filter: soft > 0.01 && soft < 0.99 ? `blur(${soft * 22}px)` : 'none',
  }
})
const hidden = computed(() => opening.value[1] - opening.value[0] < 0.5 || focus.value < 0.004)
const line = computed(() => {
  const at = opening.value.find(edge => edge > 0.5 && edge < STAGE_WIDTH - 0.5)
  return hidden.value || at === undefined ? null : at
})
</script>

<template>
  <div class="curtain" :class="{ hidden }">
    <div class="curtain__content" :style="look"><slot /></div>
    <i v-if="line !== null" :style="{ transform: `translateX(${line}px)` }" />
  </div>
</template>

<style scoped>
.curtain,
.curtain__content {
  position: absolute;
  inset: 0;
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
  box-shadow:
    0 0 26px 3px #ffffff8c,
    0 0 90px 30px #0000008c;
}
</style>
