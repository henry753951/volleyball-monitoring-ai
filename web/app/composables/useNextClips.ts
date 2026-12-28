import { watch } from 'vue'
import type { CoachMatchState } from '~/lib/coachDomain'
import { motionEnabled, needsSegments } from '~/utils/motionLayers'
import { rallyClipUrl } from '~/utils/stagePresentation'
import { prefetchClips } from './useClipStore'
import { dataSaverActive } from './useDataSaver'
import { prefetchMotion } from './useMotionMedia'
import { useMotionSettings } from './useMotionSettings'
import { prefetchRallyReplay } from './useRallyReplay'

/**
 * What comes after the clip on screen is on this device before that one ends: the film, the
 * touches and, where they are shown, the players. The clip on screen is loaded first.
 */
export function useNextClips(
  match: () => CoachMatchState['match'] | null,
  /** The next rallies, the nearest one first. */
  next: () => readonly string[],
) {
  const motion = useMotionSettings('coach')
  watch(
    () => next().join(),
    () => {
      const rallies = next().flatMap(id => {
        const rally = match()?.rallies.find(item => item.id === id)
        return rally ? [rally] : []
      })
      rallies.forEach((rally, index) => {
        const url = rallyClipUrl(rally)
        if (url) prefetchClips([url], index ? 'soon' : 'next')
        prefetchRallyReplay(rally.id)
      })
      const run = rallies[0]?.submission.analysis?.id
      if (!run || dataSaverActive.value) return
      if (motionEnabled(motion.value)) prefetchMotion(run)
      if (needsSegments(motion.value)) prefetchMotion(run, true)
    },
    { immediate: true },
  )
}
