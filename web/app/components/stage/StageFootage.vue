<script setup lang="ts">
import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import { STAGE_LEAN, type StagePictureMessage } from '~/lib/stage/stageLink'
import { emptyVideo } from '~/utils/media/emptyVideo'
import { stageMoments } from '~/utils/stage/stageHighlights'
import { playableRallies, rallyClipUrl } from '~/utils/stage/stagePresentation'

/**
 * The match itself, slowly, behind everything that is not a replay. It stays while the boards on it
 * change, so the audience never looks at an empty wall.
 */
const props = withDefaults(
  defineProps<{
    match: CoachMatchState['match']
    analytics: CoachMatchAnalytics | null
    /** Darker, for figures that cover the whole screen. */
    board?: boolean
    /** Seen now. Before that it waits on a frame, so that a board opens on a picture. */
    active?: boolean
    still?: boolean
    mirror?: boolean
    picture?: StagePictureMessage | null
    /** On a busy computer the footage stands still. */
    calm?: boolean
  }>(),
  { active: true, board: false },
)
const RATE = 0.5
/** The first seconds of a clip only show people who walk to their places. */
const START_S = 2

/** The longest rally has the most to look at. */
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
/** Behind the figures a phone needs no moving picture. */
const quiet = props.still || inject(STAGE_LEAN, ref(false)).value
const url = shallowRef(props.mirror ? null : choose())
watch([() => props.match, () => props.analytics], () => {
  if (!props.mirror) url.value ??= choose()
})
const video = useTemplateRef<HTMLVideoElement>('video')
const shown = ref(false)
/** A still picture needs no player: all of them share one small copy of the frame. */
const frozen = shallowRef<string | null>(null)
if (quiet)
  watch(
    url,
    async address => {
      if (address) frozen.value = await stillFrame(address, START_S)
      if (frozen.value) shown.value = true
    },
    { immediate: true },
  )
const clip = useClipSource(() => (quiet ? null : url.value))
function begin() {
  const element = video.value
  if (!element) return
  element.playbackRate = RATE
  if (element.currentTime < START_S && element.duration > START_S * 2) element.currentTime = START_S
}
function run() {
  const element = video.value
  if (!element) return
  if (props.still || props.calm || !props.active) element.pause()
  else void element.play().catch(() => undefined)
}
watch(() => [props.calm, props.active], run)
defineExpose({ video })
onBeforeUnmount(() => video.value && emptyVideo(video.value))
</script>

<template>
  <div class="footage" :class="{ board }">
    <div
      class="footage__picture"
      :class="{ still, waits: !active, shown: shown || (mirror && picture) }"
    >
      <StagePicture v-if="mirror && picture" :picture="picture" />
      <img v-else-if="frozen" :src="frozen" alt="" />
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
    <i class="footage__low" /><i class="footage__full" />
  </div>
</template>

<style scoped>
.footage,
.footage__picture,
.footage > i {
  position: absolute;
  inset: 0;
}
.footage {
  overflow: hidden;
  background: #0b0d10;
}
.footage__picture {
  opacity: 0;
  transition: opacity var(--focus);
}
.footage__picture.shown {
  opacity: 1;
}
.footage__picture img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.footage__picture.waits video {
  animation-play-state: paused;
}
.footage__picture video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform-origin: 50% 40%;
  animation: closer 24s linear infinite alternate;
}
.footage__picture.still video {
  animation: none;
}
/* Dark where the names stand, and all over behind figures; the two cross-fade with the boards. */
.footage__low {
  background: linear-gradient(#0b0d1040, #0b0d1026 40%, #0b0d10d9 72%, #0b0d10f5);
}
.footage__full {
  background: linear-gradient(90deg, #0b0d10f2, #0b0d10d9 60%, #0b0d10b8);
  opacity: 0;
  transition: opacity var(--focus);
}
.footage.board .footage__full {
  opacity: 1;
}
@keyframes closer {
  to {
    transform: scale(1.08);
  }
}
</style>
