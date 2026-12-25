<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { RosterPosition } from '~/lib/coreDomain'
import type { StagePictureMessage } from '~/lib/stageLink'
import { rosterPositionLabel } from '~/lib/rosterPositions'
import { busiestZone, ENOUGH_BALLS, isIn, sceneSpots, zoneName } from '~/utils/courtZones'
import type { Side } from '~/utils/stageHighlights'
import { rallyClipUrl, stageTeams, type StagePlayerCard } from '~/utils/stagePresentation'

/** One player over their best hit, with only what was counted, and where their attacks go. */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics
  player: StagePlayerCard
  side: Side
  points: number
  still?: boolean
  mirror?: boolean
  picture?: StagePictureMessage | null
}>()
const teams = computed(() => stageTeams(props.match))
const position = computed(() =>
  props.player.position === 'UNSPECIFIED'
    ? ''
    : (rosterPositionLabel(props.player.position as RosterPosition).split(' · ')[1] ?? ''),
)
/** Western names take a line each; a Chinese name stays in one piece. */
const nameLines = computed(() => props.player.name.trim().split(/\s+/).slice(0, 3))
const stats = computed(() =>
  [
    { label: '得分', value: props.points },
    { label: '殺球', value: props.player.spikes },
    { label: '發球', value: props.player.serves },
    { label: '接球', value: props.player.receives },
  ].filter(stat => stat.value),
)
const spots = computed(() =>
  teams.value
    ? sceneSpots(props.analytics, teams.value, {
        side: props.side,
        rosterEntryId: props.player.id,
        show: 'attack',
      })
    : [],
)
const enough = computed(() => spots.value.filter(isIn).length >= ENOUGH_BALLS)
const top = computed(() => busiestZone(spots.value))
const clip = computed(() => {
  const highlight = props.player.highlight
  const rally = props.match.rallies.find(item => item.id === highlight?.rallyId)
  const url = rally ? rallyClipUrl(rally) : null
  return url && highlight
    ? {
        url,
        hit: highlight.atSeconds,
        from: Math.max(0, highlight.atSeconds - 1.8),
        to: highlight.atSeconds + 1.8,
      }
    : null
})
const ready = ref(false)
</script>

<template>
  <div class="player" :class="side">
    <div class="player__picture" :class="{ ready: ready || (mirror && picture) }">
      <StagePicture v-if="mirror && picture" :picture="picture" />
      <StageClip
        v-else-if="clip"
        :key="clip.url"
        :src="clip.url"
        :from="clip.from"
        :to="clip.to"
        :hit="clip.hit"
        :active="!still"
        loop
        stored
        @state="ready ||= $event === 'ready'"
      />
    </div>
    <i class="player__shade" />
    <div v-if="enough" class="player__court">
      <CourtZones :spots="spots" color="var(--kit)" :marked="top" :dots="false" />
      <p>
        殺球落點<template v-if="top">，最常打到{{ zoneName(top) }}</template>
      </p>
    </div>
    <div class="player__who">
      <b>{{ player.jersey }}</b>
      <div>
        <h1>
          <StageFit
            v-for="line in nameLines"
            :key="line"
            :text="line"
            :size="nameLines.length > 1 ? 74 : 108"
            :width="720"
            :weight="720"
            :widest="104"
          />
        </h1>
        <p>{{ [teams?.[side].name, position].filter(Boolean).join(' · ') }}</p>
      </div>
    </div>
    <dl v-if="stats.length">
      <div v-for="stat in stats" :key="stat.label">
        <dt>{{ stat.label }}</dt>
        <dd>{{ stat.value }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.player {
  --kit: var(--home);
  --kit-ink: var(--home-ink, #fff);
  position: absolute;
  inset: 0;
  color: var(--chalk);
}
.player.away {
  --kit: var(--away);
  --kit-ink: var(--away-ink, #fff);
}
.player__picture,
.player__shade {
  position: absolute;
  inset: 0;
}
.player__picture {
  opacity: 0;
  transition: opacity var(--focus);
}
.player__picture.ready {
  opacity: 1;
}
.player__shade {
  background:
    linear-gradient(90deg, #0b0d10cc, transparent 62%),
    linear-gradient(transparent 34%, #0b0d10f2 82%);
}
.player__who {
  position: absolute;
  bottom: 260px;
  left: 110px;
  display: flex;
  align-items: stretch;
  gap: 40px;
  animation: rise var(--board-in) var(--board-delay) both;
}
.player__who b {
  min-width: 190px;
  min-height: 190px;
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
.player__who > div {
  display: grid;
  align-content: center;
  gap: 14px;
}
.player h1 {
  display: grid;
  gap: 6px;
  margin: 0;
}
.player p {
  margin: 0;
  color: #d5dbe2;
  font-size: 32px;
  font-weight: 550;
}
.player dl {
  position: absolute;
  bottom: 70px;
  left: 110px;
  display: flex;
  gap: 76px;
  margin: 0;
  animation: rise var(--board-in) 0.18s both;
}
.player dt {
  color: #c3cad3;
  font-size: 28px;
  font-weight: 550;
}
.player dd {
  margin: 4px 0 0;
  font-size: 104px;
  font-stretch: 92%;
  font-weight: 760;
  line-height: 1;
}
.player__court {
  position: absolute;
  right: 130px;
  bottom: 84px;
  width: 560px;
  perspective: 1500px;
  animation: rise var(--board-in) 0.26s both;
}
.player__court > .zones {
  transform: rotateX(30deg);
  transform-origin: 50% 100%;
}
.player__court p {
  margin-top: 26px;
  text-align: center;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
