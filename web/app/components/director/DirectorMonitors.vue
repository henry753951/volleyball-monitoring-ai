<script setup lang="ts">
import type { DirectorDesk } from '~/composables/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/useDirectorStatus'
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coachDomain'
import { DEFAULT_CUE, sameScene, type StageCue, type StageScene } from '~/lib/stageLink'
import { clipText } from '~/utils/directorStatus'

/**
 * Next on the left, on air on the right, and what moves one to the other between them. Neither
 * plays a video: the picture on air is a small copy that the big screen sends.
 */
const props = defineProps<{
  match: CoachMatchState['match']
  analytics: CoachMatchAnalytics | null
  desk: DirectorDesk
  status: DirectorStatusState
  asked: boolean
}>()
const { link, next, air } = props.desk
const { clip, health } = props.status

function cueFor(scene: StageScene, id: string): StageCue {
  const { scorebug, corner, colors, playback } = link.cue.value as StageCue
  return { ...DEFAULT_CUE, scorebug, corner, colors, playback, id, sceneId: id, scene }
}
const nextCue = computed(() => cueFor(next.value, JSON.stringify(next.value)))
/** A replay ends without a new cue, so the time belongs to the name of the scene. */
const airCue = computed(() => {
  const now = link.air.value
  return cueFor(now.scene as StageScene, `${now.sceneId}:${now.at}:${now.scene.kind}`)
})
/** Behind a replay the copy shows that replay, not the match. */
const matchPicture = computed(() =>
  air.value && (air.value.kind === 'rally' || air.value.kind === 'reel')
    ? null
    : link.picture.value,
)
const nextPicture = computed(() => (next.value.kind === 'live' ? matchPicture.value : null))
/**
 * The big screen loads the next clip onto this computer; the preview takes that copy. Asking for it
 * here too would take half of the line. An answer that never comes must not keep the preview empty.
 */
const ANSWER_MS = 3_000
const stageLoads = computed(() => {
  if (!link.connected.value || !health.value) return false
  const { state } = clip.value
  return (
    (air.value !== null && sameScene(air.value, next.value)) ||
    state === 'loading' ||
    (state === 'checking' && health.value.at - props.desk.pickedAt.value < ANSWER_MS)
  )
})
const clipNote = computed(() =>
  clip.value.state === 'loading' || clip.value.state === 'failed' ? clipText(clip.value) : '',
)
</script>

<template>
  <section class="monitors" aria-label="畫面">
    <figure class="next">
      <div>
        <StageProgram
          :match="match"
          :analytics="analytics"
          :cue="nextCue"
          :picture="nextPicture"
          :wait="stageLoads"
          still
        />
        <p v-if="clip.state === 'failed'" class="wait">這段影片讀不到</p>
      </div>
      <figcaption>
        下一個<b v-if="clipNote">{{ clipNote }}</b>
      </figcaption>
    </figure>
    <slot />
    <figure class="air" :class="{ off: !link.connected.value }">
      <div>
        <StageProgram
          v-if="link.connected.value"
          :match="match"
          :analytics="analytics"
          :cue="airCue"
          :picture="link.picture.value"
          :delay-s="health?.liveDelayS"
          mirror
        />
        <!-- Without a big screen this one is it: everything moves as it would for the audience. -->
        <StageProgram
          v-else-if="asked"
          :match="match"
          :analytics="analytics"
          :cue="link.cue.value as StageCue"
          :prepare="next"
          :layers="link.layers.value"
          @scene="desk.rehearsed.value = $event"
        />
        <p v-else>確認大螢幕中</p>
      </div>
      <figcaption>
        {{ link.connected.value ? '播出中' : asked ? '預演 · 大螢幕還沒開' : '' }}
      </figcaption>
    </figure>
  </section>
</template>

<style scoped>
.monitors {
  flex: none;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--gap);
  padding: 0 var(--side);
}
figure {
  --tally: var(--next);
  position: relative;
  width: calc(var(--monitor) * 16 / 9);
  height: var(--monitor);
  margin: 0;
}
.air {
  --tally: var(--onair);
}
.air.off {
  --tally: var(--surface-3);
}
figure > div {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: var(--r1);
  background: var(--surface);
  /* What moves inside never makes the desk lay itself out again. */
  contain: strict;
}
figure::after {
  position: absolute;
  inset: 0;
  border: 2px solid var(--tally);
  border-radius: var(--r1);
  content: '';
  pointer-events: none;
}
figcaption {
  position: absolute;
  right: 0;
  bottom: 0;
  display: flex;
  gap: var(--s2);
  padding: 3px 10px;
  border-radius: var(--r1) 0;
  background: var(--tally);
  color: var(--ink);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight-strong);
}
.air figcaption {
  color: #fff;
}
.air.off figcaption {
  color: var(--text-2);
}
figure p {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.wait {
  z-index: var(--z-sticky);
}
@media (max-aspect-ratio: 1 / 1) {
  .monitors {
    grid-template-columns: 1fr 1fr;
  }
  .monitors > :deep(.controls) {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
