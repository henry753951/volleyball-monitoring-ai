<script setup lang="ts">
import { motionAddress, readMotion } from '~/composables/replay/useMotionMedia'
import { rallyName } from '~/utils/match/rallyName'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { replayTouches } from '~/utils/replay/replayTouches'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import type { StagePictureMessage } from '~/lib/stage/stageLink'
import { busiestZone, ENOUGH_BALLS, isIn, sceneSpots, zoneName } from '~/utils/court/courtZones'
import type { Side } from '~/utils/stage/stageHighlights'
import { rallyClipUrl, stageTeams, type StagePlayerCard } from '~/utils/stage/stagePresentation'

/**
 * One player over their best hit, with only what was counted, and where their attacks go. Who it is
 * stands above it, see `StageWho`.
 */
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
const portrait = useTemplateRef<HTMLCanvasElement>('portrait')
const featured = ref(false)
const saver = useDataSaver()
const action = computed(() => {
  const hit = props.player.highlight
  return (
    hit &&
    props.analytics.action_events?.find(
      event =>
        event.roster_entry_id === props.player.id &&
        event.rally_id === hit.rallyId &&
        Number(event.anchor_time_us) / 1_000_000 === hit.atSeconds,
    )
  )
})
const replay = useStageReplay(() =>
  action.value?.analysis_run_id &&
  !saver.active.value &&
  (ready.value || props.mirror || !clip.value)
    ? action.value.rally_id
    : null,
)
// A track belongs to one run. An explicit assignment on the replay takes precedence over
// the original association in the match statistics, but may never name a different player.
const contact = computed(() => {
  const event = action.value
  const analysis = replay.value?.analysis
  if (!event || !analysis || event.analysis_run_id !== analysis.id) return null
  const index = analysis.contact_events.findIndex(item =>
    item.ball_event
      ? event.id === `ball:${event.rally_id}:${item.ball_event.ordinal}`
      : item.anchor_time_us === event.anchor_time_us,
  )
  const source = analysis.contact_events[index]
  if (!source) return null
  const hit = replayTouches(replay.value)[index]
  if (!hit || hit.landing || hit.trackId === null) return null
  const owner =
    source.ball_event?.actor?.roster_entry_id ??
    analysis.tracks.find(item => item.track_id === hit.trackId)?.identity?.roster_entry_id
  if (owner ? owner !== props.player.id : event.track_id !== hit.trackId) return null
  return { ...hit, runId: analysis.id, trackId: hit.trackId }
})

watch(
  [
    portrait,
    () => contact.value?.runId,
    () => contact.value?.frame,
    () => contact.value?.trackId,
    () => props.player.jersey,
  ],
  async ([canvas], _, cleanup) => {
    featured.value = false
    const hit = contact.value
    if (!canvas || !hit) return
    const request = new AbortController()
    cleanup(() => request.abort())
    try {
      const response = await fetch(motionAddress(hit.runId), {
        credentials: 'include',
        signal: request.signal,
      })
      if (!response.ok || request.signal.aborted) return
      const media = (await readMotion(response)) as MotionMedia
      if (request.signal.aborted || media.runId !== hit.runId || !media.frames?.[hit.frame]) return
      const { paintPortrait } = await import('~/lib/twin/portrait')
      if (request.signal.aborted) return
      const kit = getComputedStyle(canvas).getPropertyValue('--kit').trim()
      const painted = await paintPortrait(canvas, media, hit, kit, props.player.jersey)
      if (!request.signal.aborted) featured.value = painted
    } catch {
      // Missing pose data or WebGL support leaves the existing video and statistics intact.
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="player" :class="[side, { featured, compact: enough }]">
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
    <figure v-show="featured" class="portrait">
      <div class="portrait__art">
        <canvas ref="portrait" width="768" height="960" aria-hidden="true" />
      </div>
      <figcaption v-if="contact && action">
        <b>{{ contact.label }}</b>
        <span>第 {{ action.set_number }} 局　{{ rallyName(action.rally_ordinal) }}</span>
      </figcaption>
    </figure>
    <div v-if="enough" class="player__court">
      <CourtZones :spots="spots" color="var(--kit)" :marked="top" :dots="false" />
      <p>
        殺球落點<template v-if="top">，最常打到{{ zoneName(top) }}</template>
      </p>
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
  transition:
    width var(--focus),
    right var(--focus),
    bottom var(--focus);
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
/* The right column is reserved for the pose. The name and all four statistics stay on the left. */
.featured .player__shade::after {
  position: absolute;
  inset: 0 0 0 47%;
  content: '';
  background: linear-gradient(100deg, transparent 10%, #081321dd 58%, #08121f 100%);
}
.portrait {
  position: absolute;
  top: 74px;
  right: 110px;
  width: 636px;
  height: 910px;
  margin: 0;
  isolation: isolate;
  animation: rise var(--board-in) both;
}
.portrait__art {
  position: absolute;
  inset: 0 0 74px;
  background: radial-gradient(
    ellipse at 50% 52%,
    color-mix(in srgb, var(--kit) 42%, transparent),
    transparent 70%
  );
}
.portrait__art::before,
.portrait__art::after {
  position: absolute;
  inset: 11% 23% 9% 29%;
  z-index: -1;
  content: '';
  transform: skewX(-13deg);
  background: linear-gradient(175deg, color-mix(in srgb, var(--kit) 47%, transparent), transparent);
  border-top: 4px solid var(--kit);
}
.portrait__art::after {
  inset: 23% 17% 18% 82%;
  opacity: 0.6;
}
.portrait canvas {
  width: 100%;
  height: 100%;
  object-fit: contain;
  filter: drop-shadow(10px 16px 10px #02061188);
}
.portrait figcaption {
  position: absolute;
  inset: auto 26px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 16px;
  border-top: 2px solid #ffffff4a;
  font-size: 28px;
  font-weight: 550;
  color: #d5dbe2;
}
.portrait b {
  border-left: 8px solid var(--kit);
  padding-left: 18px;
  color: var(--chalk);
  font-size: 32px;
}
.compact .portrait {
  top: 32px;
  height: 493px;
}
.featured .player__court {
  right: 242px;
  bottom: 62px;
  width: 372px;
}
.featured .player__court p {
  margin: 20px -80px 0;
  font-size: 28px;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(28px);
  }
}
</style>
