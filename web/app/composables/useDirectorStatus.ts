import { useIntervalFn } from '@vueuse/core'
import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { CoachMatchState } from '~/lib/coachDomain'
import { readState } from '~/lib/readState'
import { sameScene, type StageHealth, type StageScene } from '~/lib/stageLink'
import { analysisJobs, currentHealth, deskStatus, nextClip } from '~/utils/directorStatus'
import { analysisBacklog } from '~/utils/scoreProgress'
import { liveCaptureId, rallyClipUrl } from '~/utils/stagePresentation'
import { clipStatus } from './useClipStore'
import type { DirectorDesk } from './useDirectorDesk'
import { useNetHealth } from './useNetHealth'

/** One value a second, one minute. */
const HISTORY = 60

/** Everything the desk knows about the big screen, the line and the clips. */
export function useDirectorStatus(
  desk: DirectorDesk,
  match: MaybeRefOrGetter<CoachMatchState['match'] | null>,
) {
  const net = useNetHealth()
  const now = ref(Date.now())
  const { link } = desk
  const health = computed(() => currentHealth(link.health.value as StageHealth | null, now.value))
  const speed = computed(() => health.value?.downKbps ?? net.downKbps.value)
  const fpsHistory = ref<(number | null)[]>([])
  const speedHistory = ref<(number | null)[]>([])
  useIntervalFn(() => {
    now.value = Date.now()
    fpsHistory.value = [...fpsHistory.value, health.value?.fps ?? null].slice(-HISTORY)
    speedHistory.value = [...speedHistory.value, speed.value].slice(-HISTORY)
  }, 1_000)

  const clip = computed(() => {
    const scene = desk.next.value
    const rally =
      scene.kind === 'rally'
        ? toValue(match)?.rallies.find(item => item.id === scene.rallyId)
        : undefined
    return nextClip({
      scene,
      pickedAt: desk.pickedAt.value,
      connected: link.connected.value,
      air: desk.air.value,
      health: health.value,
      failed: link.failed.value as StageScene | null,
      stored: rally ? clipStatus(rallyClipUrl(rally)) : null,
    })
  })
  /** Pressed, but it still has to load; it goes on air by itself. */
  const waiting = computed(() =>
    link.connected.value
      ? Boolean(health.value?.clipWaiting) &&
        sameScene(link.cue.value.scene as StageScene, desk.next.value)
      : // The rehearsal waits in the same way; the time a clip needs must not look like a dead button.
        clip.value.state === 'loading' &&
        desk.taken.value !== null &&
        sameScene(desk.taken.value, desk.next.value),
  )
  const jobs = computed(() => {
    const current = toValue(match)
    return current ? analysisJobs(current) : []
  })
  /** Only for a match that is on now: an old one is not behind anything. */
  const backlog = computed(() => {
    const current = toValue(match)
    return current && liveCaptureId(current) ? analysisBacklog(current, now.value) : null
  })
  const items = computed(() =>
    deskStatus({
      connected: link.connected.value,
      unanswered: link.unanswered.value,
      health: health.value,
      net: {
        online: net.online.value,
        level: net.level.value,
        rttMs: net.rttMs.value,
        downKbps: speed.value,
        dataAgeMs: net.dataAgeMs.value,
      },
      read: readState.value,
      clip: clip.value,
      jobs: jobs.value,
      behindS: backlog.value?.behindS ?? null,
    }),
  )
  watch(link.connected, connected => {
    if (!connected) fpsHistory.value = []
  })
  return { net, health, speed, fpsHistory, speedHistory, clip, waiting, jobs, backlog, items }
}
export type DirectorStatusState = ReturnType<typeof useDirectorStatus>
