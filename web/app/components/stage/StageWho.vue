<script setup lang="ts">
import type { RosterPosition } from '~/lib/app/coreDomain'
import { rosterPositionLabel } from '~/lib/coach/rosterPositions'
import type { StageScene } from '~/lib/stage/stageLink'
import { STAGE_WIDTH } from '~/lib/stage/stageMotion'
import type { Side } from '~/utils/stage/stageHighlights'
import type { StagePlayerCard } from '~/utils/stage/stagePresentation'

/**
 * Whom the scene is about: number, name and the colour of the team. It belongs to no scene, so it
 * stays while the content below it changes, and only moves to where the next one has room for it.
 */
const props = defineProps<{
  player: StagePlayerCard
  side: Side
  team: string
  kind: StageScene['kind']
  /** Where the score stands; over a picture this goes across from it. */
  corner: 'left' | 'right'
}>()
const position = computed(() =>
  props.player.position === 'UNSPECIFIED'
    ? ''
    : (rosterPositionLabel(props.player.position as RosterPosition).split(' · ')[1] ?? ''),
)
/** Two lines at most: the family name has its own, a Chinese name stays in one piece. */
const nameLines = computed(() => {
  const words = props.player.name.trim().split(/\s+/)
  return words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)!] : words
})

const EDGE = { x: 48, y: 44 }
const SMALL = 104 / 190
const OVER_PICTURE = 0.42
const root = useTemplateRef<HTMLElement>('root')
const size = shallowRef({ width: 0, height: 0 })
useStageSize(root, () => {
  size.value = { width: root.value?.offsetWidth ?? 0, height: root.value?.offsetHeight ?? 0 }
})
const at = computed(() => {
  if (props.kind === 'player') return { x: 110, y: 588, scale: 1 }
  if (props.kind !== 'reel') return { x: 110, y: 84, scale: SMALL }
  const width = size.value.width * OVER_PICTURE
  const x = props.corner === 'right' ? EDGE.x : STAGE_WIDTH - EDGE.x - width
  return {
    x,
    y: EDGE.y,
    scale: OVER_PICTURE,
  }
})
/** It moves only when it has stood somewhere before. */
const stands = ref(false)
watch(size, () => requestAnimationFrame(() => (stands.value = true)), { once: true })
/** What lies over the picture keeps clear of it. */
const { block } = useStageLayout()
watch(
  [at, size, () => props.kind],
  () =>
    block(
      'who',
      props.kind === 'reel' && size.value.width
        ? {
            x: at.value.x,
            y: at.value.y,
            width: size.value.width * at.value.scale,
            height: size.value.height * at.value.scale,
          }
        : null,
    ),
  { immediate: true },
)
</script>

<template>
  <div
    ref="root"
    class="who"
    :class="[side, { stands, small: kind !== 'player' }]"
    :style="{ transform: `translate(${at.x}px, ${at.y}px) scale(${at.scale})` }"
  >
    <b>{{ player.jersey }}</b>
    <div>
      <h1>
        <StageFit
          v-for="line in nameLines"
          :key="line"
          :text="line"
          :size="nameLines.length > 1 ? 68 : 108"
          :width="720"
          :weight="720"
          :widest="104"
        />
      </h1>
      <p>{{ [team, position].filter(Boolean).join(' · ') }}</p>
    </div>
  </div>
</template>

<style scoped>
.who {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 0;
  left: 0;
  height: 190px;
  display: flex;
  align-items: stretch;
  background: transparent;
  color: var(--chalk);
  transform-origin: 0 0;
}
.who.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.who.stands {
  transition: transform var(--focus);
}
.who b {
  min-width: 190px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  padding: 0 24px;
  background: var(--kit);
  color: var(--kit-ink);
  font-size: 150px;
  font-stretch: 90%;
  font-weight: 800;
  line-height: 1;
}
.who > div {
  position: relative;
  display: grid;
  align-content: center;
  gap: 12px;
  padding: 0 46px 0 40px;
}
/* Over a bright picture the name needs its own ground; it is there before the name arrives. */
.who > div::before {
  position: absolute;
  z-index: -1;
  inset: 0;
  background: #0b0d10;
  content: '';
  opacity: 0;
  transition: opacity var(--focus);
}
.who.small > div::before {
  opacity: 1;
}
.who h1 {
  display: grid;
  gap: 6px;
  margin: 0;
}
.who p {
  margin: 0;
  color: #d5dbe2;
  font-size: 30px;
  line-height: 1;
  font-weight: 550;
  white-space: nowrap;
  transition: opacity var(--focus);
}
/* Too small to be read from the stands there; the name takes the middle. */
.who.small p {
  opacity: 0;
}
.who h1 {
  transition: transform var(--focus);
}
.who.small h1 {
  transform: translateY(21px);
}
.who-enter-active {
  transition: opacity var(--board-in) var(--board-delay);
}
.who-leave-active {
  transition: opacity var(--board-out);
}
.who-enter-from,
.who-leave-to {
  opacity: 0;
}
</style>
