<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import type { StagePictureMessage } from '~/lib/stageLink'
import { stageMoments } from '~/utils/stageHighlights'
import {
  playableRallies,
  rallyClipUrl,
  stageScore,
  stageSets,
  stageTeams,
} from '~/utils/stagePresentation'

/**
 * Who plays: the match itself fills the screen, slowly, and the two teams stand on it with what
 * they have won so far. Before the first rally there are only the names.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  still?: boolean
  mirror?: boolean
  picture?: StagePictureMessage | null
  /** On a busy computer the footage stands still. */
  calm?: boolean
}>()
const SIDES = ['home', 'away'] as const
const RATE = 0.5
/** The first seconds of a clip only show people who walk to their places. */
const START_S = 2

const teams = computed(() => stageTeams(props.match))
const score = computed(() => stageScore(props.match, null))
const sets = computed(() => stageSets(props.match).filter(set => set.home + set.away > 0))

/** The longest rally has the most to look at. It stays the same while the card is on. */
function choose() {
  const rallies = playableRallies(props.match)
  const longest = props.analytics
    ? stageMoments(props.match, props.analytics).toSorted(
        (left, right) => right.contacts - left.contacts,
      )[0]?.rallyId
    : undefined
  const rally = rallies.find(item => item.id === longest) ?? rallies.at(-1)
  return rally ? rallyClipUrl(rally) : null
}
const url = shallowRef(props.mirror ? null : choose())
watch([() => props.match, () => props.analytics], () => {
  if (!props.mirror) url.value ??= choose()
})
const clip = useClipSource(url)
const video = useTemplateRef<HTMLVideoElement>('video')
const shown = ref(false)
function begin() {
  const element = video.value
  if (!element) return
  element.playbackRate = RATE
  if (element.currentTime < START_S && element.duration > START_S * 2) element.currentTime = START_S
}
function run() {
  const element = video.value
  if (!element) return
  if (props.still || props.calm) element.pause()
  else void element.play().catch(() => undefined)
}
watch(() => props.calm, run)
</script>

<template>
  <div v-if="teams" class="matchup">
    <div class="matchup__footage" :class="{ still, shown: shown || mirror }">
      <StagePicture v-if="mirror && picture" :picture="picture" />
      <video
        v-else-if="clip.src.value"
        ref="video"
        :src="clip.src.value"
        muted
        loop
        playsinline
        preload="auto"
        @loadedmetadata="begin"
        @loadeddata="((shown = true), run())"
        @error="clip.reload()"
      />
    </div>
    <div class="matchup__teams" :style="{ '--sets': sets.length }">
      <template v-for="(side, index) in SIDES" :key="side">
        <div class="matchup__name" :class="side" :style="{ '--i': index }">
          <StageFit
            :text="teams[side].name"
            :size="132"
            :width="1_000"
            :weight="720"
            :widest="106"
          />
        </div>
        <template v-if="sets.length && score">
          <b class="matchup__won" :style="{ '--i': index }">{{ score[side].sets }}</b>
          <span
            v-for="set in sets"
            :key="set.number"
            :class="{ lost: set[side] < set[side === 'home' ? 'away' : 'home'] }"
            :style="{ '--i': index }"
            >{{ set[side] }}</span
          >
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.matchup {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #0b0d10;
}
.matchup__footage {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity var(--focus);
}
.matchup__footage.shown {
  opacity: 1;
}
.matchup__footage video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform-origin: 50% 40%;
  animation: closer 24s linear both;
}
.matchup__footage.still video {
  animation: none;
}
/* Dark only where the names are, so the hall stays a picture and not a background. */
.matchup__footage::after {
  position: absolute;
  inset: 0;
  background: linear-gradient(#0b0d1040, #0b0d1026 40%, #0b0d10d9 72%, #0b0d10f5);
  content: '';
}
.matchup__teams {
  position: absolute;
  right: 110px;
  bottom: 84px;
  left: 110px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px repeat(var(--sets), 128px);
  align-items: center;
  row-gap: 14px;
  color: var(--chalk);
  text-align: right;
}
.matchup__teams > * {
  animation: up var(--board-in) calc(var(--board-delay) + var(--i) * 0.08s) both;
}
.matchup__name {
  --kit: var(--home);
  height: 146px;
  display: flex;
  grid-column: 1;
  align-items: center;
  padding-left: 32px;
  border-left: 8px solid var(--kit);
  text-align: left;
}
.matchup__name.away {
  --kit: var(--away);
}
.matchup__won {
  font-size: 132px;
  font-stretch: 92%;
  font-weight: 760;
  line-height: 1;
}
.matchup__teams > span {
  font-size: 64px;
  font-stretch: 94%;
  font-weight: 640;
  line-height: 1;
}
.matchup__teams > .lost {
  color: #ffffff8c;
}
@keyframes closer {
  to {
    transform: scale(1.08);
  }
}
@keyframes up {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
