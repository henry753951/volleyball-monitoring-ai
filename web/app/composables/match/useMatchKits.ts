import {
  computed,
  onScopeDispose,
  readonly,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import { createCoreDomainClient, createGraphQLTransport } from '~/lib/app/coreDomain'
import { inkOn, isDefaultKit, kitsFrom, medianColor } from '~/lib/match/shirtColors'
import {
  DEFAULT_COLORS,
  parseStageCue,
  stageChannelName,
  type TeamColors,
} from '~/lib/stage/stageLink'
import { boxesAt } from '~/utils/stage/stageOverlay'
import { resolveFrameFromRate, resolveFrameFromTimeline } from '~/utils/media/overlayFrameTimeline'
import { trackSides } from '~/utils/replay/replayTouches'
import { playableRallies, rallyClipUrl } from '~/utils/stage/stagePresentation'
import { useAnalysisFrameChunks } from '../replay/useAnalysisFrameChunks'
import { useRallyReplay } from '../replay/useRallyReplay'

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

type KitSource = Pick<CoachMatchState['match'], 'id' | 'kits'> & {
  readonly teams: readonly { readonly id: string }[]
}
interface KeptKits {
  by: 'person' | 'shirts'
  colors: TeamColors
}
/** What the server keeps for all devices, by match. Not in here: not asked, or an older server. */
const kept = shallowRef<Record<string, KeptKits | null>>({})
const teamIds = new Map<string, [home: string, away: string]>()
/** An answer that was on its way during a change still has the colours from before it. */
const ANSWERS_FROM_BEFORE_MS = 3_000
const changedAt = new Map<string, number>()

function keep(matchId: string, next: KeptKits | null) {
  if (matchId in kept.value && JSON.stringify(kept.value[matchId]) === JSON.stringify(next)) return
  kept.value = { ...kept.value, [matchId]: next }
}
function parseKits(matchId: string, value: unknown): KeptKits | null {
  const kits = value as CoachMatchState['match']['kits']
  const [home, away] = (teamIds.get(matchId) ?? []).map(id => kits?.colors?.[id])
  return kits && home && away ? { by: kits.by, colors: { home, away } } : null
}
/** Takes over what the state of a match says about its colours. */
export function noteMatchKits(match: KitSource | null | undefined) {
  const [home, away] = match?.teams ?? []
  if (!match || !home || !away) return
  teamIds.set(match.id, [home.id, away.id])
  if (match.kits === undefined) return
  if (Date.now() - (changedAt.get(match.id) ?? -Infinity) < ANSWERS_FROM_BEFORE_MS) return
  keep(match.id, parseKits(match.id, match.kits))
}
/** Who decided the colours that the server keeps. */
export const kitsBy = (matchId: string) => kept.value[matchId]?.by ?? null

/** For all devices. Shown at once, and taken back when the server refuses. Null clears them. */
export async function saveKits(matchId: string, colors: TeamColors | null, read = false) {
  const teams = teamIds.get(matchId)
  if (!teams) throw new Error('還沒讀到這場比賽，請稍後再試。')
  const before = kept.value[matchId]
  const next: KeptKits | null = colors && { by: read ? 'shirts' : 'person', colors }
  // No answer takes this long; it ends below.
  changedAt.set(matchId, Infinity)
  keep(matchId, next)
  try {
    const answer = await createCoreDomainClient(createGraphQLTransport('/graphql')).setMatchKits({
      matchId,
      teamIds: colors ? teams : [],
      colors: colors ? [colors.home, colors.away] : [],
      read,
    })
    // Somebody may have changed them again meanwhile.
    if (JSON.stringify(kept.value[matchId]) === JSON.stringify(next))
      keep(matchId, parseKits(matchId, answer))
  } catch (cause) {
    if (JSON.stringify(kept.value[matchId]) === JSON.stringify(next)) {
      const { [matchId]: _refused, ...rest } = kept.value
      kept.value = before === undefined ? rest : { ...rest, [matchId]: before }
    }
    throw cause
  } finally {
    changedAt.set(matchId, Date.now())
  }
}

/**
 * What a person chose for all devices, else what the director chose on this computer, else the
 * colours of the shirts, else the usual two.
 */
export function kitsOf(matchId: string, chosen: TeamColors): TeamColors {
  const all = kept.value[matchId]
  if (all?.by === 'person') return all.colors
  if (!isDefaultKit(chosen)) return chosen
  return all?.colors ?? shirts(matchId) ?? DEFAULT_COLORS
}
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
let kitPages = 0
export function useMatchKits(matchId: MaybeRefOrGetter<string>) {
  if (typeof window === 'undefined') return
  kitPages += 1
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
  watch([() => toValue(matchId), seen, kept], ([id]) => show(id), { immediate: true })
  onScopeDispose(() => {
    window.removeEventListener('storage', onStorage)
    kitPages -= 1
    // The next page is set up before this one goes, and already shows its own.
    if (!kitPages) show('')
  })
}

/** How often somebody asked to read the shirts again, by match. */
const askedAgain = shallowRef<Record<string, number>>({})
/** Forgets the colours, also what was chosen, and reads the shirts of another rally. */
export async function readShirtsAgain(matchId: string) {
  await saveKits(matchId, null)
  try {
    localStorage.removeItem(seenKey(matchId))
    const cue = parseStageCue(read(stageChannelName(matchId)))
    if (cue)
      localStorage.setItem(
        stageChannelName(matchId),
        JSON.stringify({ ...cue, colors: DEFAULT_COLORS }),
      )
  } catch {
    // Without storage nothing was kept here either.
  }
  const { [matchId]: _old, ...rest } = seen.value
  seen.value = rest
  askedAgain.value = { ...askedAgain.value, [matchId]: (askedAgain.value[matchId] ?? 0) + 1 }
}

const LOOKS_AT = [0.3, 0.45, 0.6]
const WIDTH = 1280
const HEIGHT = 720
/** So many rallies are looked at before the shirts count as not readable. */
const RALLIES = 3
/**
 * Reads the shirts once per match, from a few pictures of one analysed rally: the analysis knows
 * where the players of each side stand. What was read goes to the server for the other devices.
 */
export function useShirtColors(match: MaybeRefOrGetter<CoachMatchState['match'] | null>) {
  const rallyId = shallowRef<string | null>(null)
  const unclear = ref(false)
  const reading = computed(() => rallyId.value !== null && !unclear.value)
  if (typeof window === 'undefined') return { reading, unclear }
  const frame = shallowRef(0)
  const { replay } = useRallyReplay(rallyId)
  const chunks = useAnalysisFrameChunks(() => replay.value?.analysis?.id ?? null, frame)
  let video: HTMLVideoElement | null = null
  let stopped = false
  let again = 0
  /** Which of the analysed rallies is looked at. */
  let place = 0
  let looked = 0
  let offered = false
  /** Moves with every look, also when it is at the same rally again. */
  const look = ref(0)
  function start(current: CoachMatchState['match']) {
    const rallies = analysed(current)
    if (!rallies.length) return
    look.value += 1
    rallyId.value = rallies[place % rallies.length]!.id
  }
  function missed(current: CoachMatchState['match']) {
    looked += 1
    place += 1
    if (looked < Math.min(RALLIES, analysed(current).length)) start(current)
    else unclear.value = true
  }
  const analysed = (current: CoachMatchState['match']) =>
    playableRallies(current).filter(item => item.submission.analysis?.status === 'completed')
  /** Viewers may not write; then the colours stay on this device. */
  function offer(matchId: string, colors: TeamColors) {
    if (offered || !(matchId in kept.value) || kitsBy(matchId) === 'person') return
    offered = true
    saveKits(matchId, colors, true).catch(() => undefined)
  }
  function letGo() {
    video?.removeAttribute('src')
    video?.load()
    video = null
    rallyId.value = null
  }
  watch(
    [() => toValue(match), askedAgain] as const,
    ([current]) => {
      if (!current) return
      noteMatchKits(current)
      const asked = askedAgain.value[current.id] ?? 0
      if (asked !== again) {
        again = asked
        place += 1
        looked = 0
        unclear.value = offered = false
        letGo()
      }
      if (rallyId.value || unclear.value || kept.value[current.id]) return
      const known = shirts(current.id)
      if (known) return offer(current.id, known)
      start(current)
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
  watch([() => chunks.manifest.value, replay, rallyId, look] as const, async ([manifest]) => {
    const current = toValue(match)
    const value = replay.value
    if (value?.rally.id !== rallyId.value) return
    if (manifest?.analysis_id !== value?.analysis?.analysis_id) return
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
    const mine = () => picture === video && !stopped
    const opened = await until(() => picture.readyState >= 1 || !mine())
    if (!mine()) return
    if (!context || !opened) {
      letGo()
      missed(current)
      return
    }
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
      if (!mine()) return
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
    if (!mine()) return
    letGo()
    const colors = kitsFrom(found.home, found.away)
    if (!colors) {
      missed(current)
      return
    }
    seen.value = { ...seen.value, [current.id]: colors }
    try {
      localStorage.setItem(seenKey(current.id), JSON.stringify(colors))
    } catch {
      // Without storage they are read again next time.
    }
    offer(current.id, colors)
  })
  onScopeDispose(() => {
    stopped = true
    video?.removeAttribute('src')
  })
  return { reading, unclear }
}
