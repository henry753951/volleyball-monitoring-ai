<script setup lang="ts">
import { computed } from 'vue'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import {
  distributionView,
  type DistributionScene,
  attackersView,
  connectionsView,
  type AttackersScene,
  type ConnectionsScene,
} from '~/utils/stage/stageDistribution'

/** How each team plays its first attack after a reception, as a picture of the ball's way. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  scene: ConnectionsScene | AttackersScene | DistributionScene
  still?: boolean
}>()

const WORDS = {
  distribution: {
    title: '舉球分配',
    sub: '舉球員把球傳給誰，越粗越常傳',
    none: '還沒有認出舉球給誰',
  },
  connections: { title: '接發路徑', sub: '誰接、誰舉、誰打', none: '還沒有完整的三次觸球' },
  attackers: { title: '攻擊重心', sub: '一格一次出手，實心是得分', none: '還沒有攻擊紀錄' },
} as const
const words = computed(() => WORDS[props.scene.kind])
const part = computed(() => (props.scene.pick?.set ? `第 ${props.scene.pick.set} 局　` : ''))
type View =
  | { kind: 'distribution'; teams: ReturnType<typeof distributionView> }
  | { kind: 'connections'; teams: ReturnType<typeof connectionsView> }
  | { kind: 'attackers'; teams: ReturnType<typeof attackersView> }
const view = computed((): View => {
  const { scene, match, analytics } = props
  if (scene.kind === 'distribution')
    return { kind: scene.kind, teams: distributionView(scene, match, analytics) }
  return scene.kind === 'connections'
    ? { kind: scene.kind, teams: connectionsView(scene, match, analytics) }
    : { kind: scene.kind, teams: attackersView(scene, match, analytics) }
})
const SIDES = [0, 1] as const
</script>

<template>
  <section class="stories" :aria-label="words.title" :class="{ still }">
    <header>
      <h1>{{ words.title }}</h1>
      <span>{{ part }}{{ words.sub }}</span>
    </header>
    <section v-for="at in SIDES" :key="at" class="team" :class="view.teams[at]!.side">
      <h2>
        <StageFit
          :text="view.teams[at]!.name"
          :size="54"
          :width="600"
          :weight="760"
          :widest="106"
        />
      </h2>
      <p v-if="!view.teams[at]!.rows.length">{{ words.none }}</p>
      <StageStreams
        v-else-if="view.kind === 'distribution' && view.teams[at]!.ways"
        :columns="['舉球', '攻擊']"
        :rows="view.teams[at]!.ways!"
        :total="view.teams[at]!.stats?.known ?? 0"
        :still="still"
      />
      <StageSetterFan
        v-else-if="view.kind === 'distribution'"
        :rows="view.teams[at]!.rows"
        :still="still"
      />
      <StageStreams
        v-else-if="view.kind === 'connections'"
        :columns="['接發', '舉球', '攻擊']"
        :rows="
          view.teams[at]!.rows.map(row => ({
            people: [row.receiver, row.setter, row.attacker],
            count: row.count,
          }))
        "
        :total="view.teams[at]!.stats?.known ?? 0"
        :still="still"
      />
      <StageAttackers v-else :rows="view.teams[at]!.rows" :still="still" />
    </section>
  </section>
</template>

<style scoped>
.stories {
  position: absolute;
  inset: 0;
  color: var(--chalk);
  line-height: 1;
}
header {
  position: absolute;
  top: 74px;
  left: 110px;
  display: flex;
  align-items: baseline;
  gap: 30px;
  animation: lift var(--board-in) both;
}
h1,
h2,
p {
  margin: 0;
}
h1 {
  font-size: 76px;
  font-weight: 780;
}
header span {
  color: #c3cad3;
  font-size: 34px;
  font-weight: 580;
}
.team {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  top: 196px;
  bottom: 60px;
  left: 110px;
  width: 820px;
}
.team.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
  right: 110px;
  left: auto;
}
h2 {
  height: 92px;
  display: flex;
  align-items: center;
  padding: 0 60px 0 30px;
  background: var(--kit);
  color: var(--kit-ink);
  clip-path: polygon(0 0, 100% 0, calc(100% - 14px) 100%, 0 100%);
  animation: open var(--plate) both;
}
.team > :not(h2) {
  position: absolute;
  inset: 92px 0 0;
}
p {
  display: grid;
  place-content: center;
  color: #c3cad3;
  font-size: 38px;
  font-weight: 560;
}
.still *,
.still :deep(*) {
  animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .stories *,
  .stories :deep(*) {
    animation: none !important;
  }
}
@keyframes open {
  from {
    clip-path: polygon(0 0, 0 0, 0 100%, 0 100%);
  }
}
@keyframes lift {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
