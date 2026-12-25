import { onScopeDispose, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { CoachMatchState } from '~/lib/coachDomain'
import { inkOn, isDefaultKit, kitsFrom, medianColor } from '~/lib/shirtColors'
import { DEFAULT_COLORS, parseStageCue, stageChannelName, type TeamColors } from '~/lib/stageLink'
import { boxesAt } from '~/utils/stageOverlay'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/overlayFrameTimeline'
import { trackSides } from '~/utils/replayTouches'
import { playableRallies, rallyClipUrl } from '~/utils/stagePresentation'
import { useAnalysisFrameChunks } from './useAnalysisFrameChunks'
import { useRallyReplay } from './useRallyReplay'

const seenKey = (matchId: string) => `vollyai-shirts:${matchId}`
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
/** What was read from the shirts, by match. */
const seen = shallowRef<Record<string, TeamColors>>({})
function shirts(matchId: string): TeamColors | null {
  const known = seen.value[matchId]
  if (known) return known
  if (typeof window === 'undefined') return null
  const stored = read(seenKey(matchId)) as TeamColors | null
  return stored?.home && stored.away ? stored : null
}

/** What the director chose, else the colours of the shirts, else the usual two. */
export const kitsOf = (matchId: string, chosen: TeamColors): TeamColors =>
  isDefaultKit(chosen) ? (shirts(matchId) ?? DEFAULT_COLORS) : chosen
export function storedKits(matchId: string): TeamColors {
  return kitsOf(matchId, parseStageCue(read(stageChannelName(matchId)))?.colors ?? DEFAULT_COLORS)
}
/** For the style of an element: the two colours, and what can be read on them. */
export const kitStyle = (colors: TeamColors) => ({
  '--home': colors.home,
  '--away': colors.away,
  '--home-ink': inkOn(colors.home),
  '--away-ink': inkOn(colors.away),
})

const kits = shallowRef<TeamColors>(DEFAULT_COLORS)
/** The colours of the two teams on the coach pages, for canvas; CSS uses `--home` and `--away`. */
export const matchKits = readonly(kits)

/**
 * Puts them on the document, so that dialogs and menus under <body> have them too. The desk and
 * the big screen set their own.
 */
export function useMatchKits(matchId: MaybeRefOrGetter<string>) {
  if (typeof window === 'undefined') return
  const { style } = document.documentElement
  function show(id: string) {
    const next = id ? storedKits(id) : DEFAULT_COLORS
    if (next.home === kits.value.home && next.away === kits.value.away) return
    kits.value = next
    for (const [name, value] of Object.entries(kitStyle(next)))
      if (isDefaultKit(next)) style.removeProperty(name)
      else style.setProperty(name, value)
  }
  // The desk in another window changes them while this page is open.
  const onStorage = (event: StorageEvent) => {
    const id = toValue(matchId)
    if (event.key === stageChannelName(id) || event.key === seenKey(id)) show(id)
  }
  window.addEventListener('storage', onStorage)
  watch([() => toValue(matchId), seen], ([id]) => show(id), { immediate: true })
  onScopeDispose(() => {
    window.removeEventListener('storage', onStorage)
    show('')
  })
}

const LOOKS_AT = [0.3, 0.45, 0.6]
const WIDTH = 1280
const HEIGHT = 720
/**
 * Reads the shirts once per match and computer, from a few pictures of one analysed rally: the
 * analysis knows where the players of each side stand.
 */
export function useShirtColors(match: MaybeRefOrGetter<CoachMatchState['match'] | null>) {
  if (typeof window === 'undefined') return
  const rallyId = shallowRef<string | null>(null)
  const frame = shallowRef(0)
  const { replay } = useRallyReplay(rallyId)
  const chunks = useAnalysisFrameChunks(() => replay.value?.analysis?.id ?? null, frame)
  let video: HTMLVideoElement | null = null
  let stopped = false
  watch(
    () => toValue(match),
    current => {
      if (!current || rallyId.value || shirts(current.id)) return
      const rally = playableRallies(current).find(
        item => item.submission.analysis?.status === 'completed',
      )
      if (rally) rallyId.value = rally.id
    },
    { immediate: true },
  )
  const until = async (ready: () => boolean) => {
    for (let tries = 0; tries < 100 && !stopped; tries += 1) {
      if (ready()) return true
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return false
  }
  watch(
    () => chunks.manifest.value,
    async manifest => {
      const current = toValue(match)
      const value = replay.value
      const rally = current?.rallies.find(item => item.id === rallyId.value)
      const url = rally && rallyClipUrl(rally)
      if (!manifest || !current || !value || !url || video) return
      video = Object.assign(document.createElement('video'), {
        muted: true,
        preload: 'auto',
        playsInline: true,
        src: url,
      })
      const picture = video
      const context = Object.assign(document.createElement('canvas'), {
        width: WIDTH,
        height: HEIGHT,
      }).getContext('2d', { willReadFrequently: true })
      if (!context || !(await until(() => picture.readyState >= 1))) return
      const sides = trackSides(value)
      const homeLeft = value.rally.left_team.id === current.teams[0]?.id
      const found = { home: [], away: [] } as Record<
        'home' | 'away',
        (readonly [number, number, number])[]
      >
      for (const share of LOOKS_AT) {
        const at = share * picture.duration
        const us = String(Math.round(at * 1_000_000))
        const timing = manifest.frame_timing
        frame.value = timing
          ? resolveFrameFromTimeline(us, timing.clip_time_us, timing.clip_end_time_us)
          : resolveFrameFromRate(us, manifest.video.fps, manifest.video.total_frames)
        picture.currentTime = at
        const holds = () => {
          const chunk = chunks.currentChunk.value
          const local = chunk ? frame.value - Number(chunk.startFrameIndex) : -1
          return chunk !== null && local >= 0 && local < chunk.frameCount
        }
        if (!(await until(() => !picture.seeking && picture.readyState >= 2 && holds()))) continue
        context.drawImage(picture, 0, 0, WIDTH, HEIGHT)
        const rect = { x: 0, y: 0, width: WIDTH, height: HEIGHT }
        for (const box of boxesAt(chunks.currentChunk.value!, frame.value, rect)) {
          const side = sides.get(box.trackId)
          if (!side || box.width < 12 || box.height < 36) continue
          // The chest: below the head, above the shorts, without the arms.
          const pixels = context.getImageData(
            Math.round(box.x + box.width * 0.35),
            Math.round(box.y + box.height * 0.22),
            Math.max(2, Math.round(box.width * 0.3)),
            Math.max(2, Math.round(box.height * 0.18)),
          )
          const color = medianColor(pixels.data)
          if (color) found[(side === 'left') === homeLeft ? 'home' : 'away'].push(color)
        }
      }
      picture.removeAttribute('src')
      picture.load()
      const colors = stopped ? null : kitsFrom(found.home, found.away)
      if (!colors) return
      seen.value = { ...seen.value, [current.id]: colors }
      try {
        localStorage.setItem(seenKey(current.id), JSON.stringify(colors))
      } catch {
        // Without storage they are read again next time.
      }
    },
  )
  onScopeDispose(() => {
    stopped = true
    video?.removeAttribute('src')
  })
}
