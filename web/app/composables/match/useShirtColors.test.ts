import { beforeEach, expect, it, vi } from 'vitest'
import { effectScope, shallowRef, watch, type Ref } from 'vue'

/** Two teams on both sides of the net; the pixels under a box are the colour of its team. */
const box = (trackId: number, x: number) => ({ trackId, x, y: 0, width: 40, height: 100 })
let paint: (x: number) => number[]

vi.mock('../replay/useRallyReplay', () => ({
  useRallyReplay: (rallyId: Ref<string | null>) => {
    const replay = shallowRef<unknown>(null)
    watch(
      rallyId,
      id =>
        (replay.value = id && {
          rally: { id, left_team: { id: 't1' } },
          // As on the server: the run and what the engine called it are two numbers.
          analysis: { id: `run-${id}`, analysis_id: `engine-${id}` },
        }),
      { immediate: true },
    )
    return { replay }
  },
}))
vi.mock('../replay/useAnalysisFrameChunks', () => ({
  useAnalysisFrameChunks: (run: () => string | null) => {
    const manifest = shallowRef<unknown>(null)
    watch(
      run,
      id =>
        (manifest.value = id && {
          analysis_id: id.replace('run-', 'engine-'),
          frame_timing: null,
          video: { fps: { num: 30, den: 1 }, total_frames: '300' },
        }),
      { immediate: true },
    )
    return {
      manifest,
      currentChunk: shallowRef({ startFrameIndex: '0', frameCount: 1_000 }),
    }
  },
}))
vi.mock('~/utils/replay/replayTouches', () => ({
  trackSides: () => new Map([1, 2, 3, 4].map(id => [id, id < 3 ? 'left' : 'right'])),
}))
vi.mock('~/utils/stage/stageOverlay', () => ({
  boxesAt: () => [box(1, 0), box(2, 100), box(3, 700), box(4, 800)],
}))
const { kitsBy, kitsOf, noteMatchKits, readShirtsAgain, useShirtColors } =
  await import('./useMatchKits')
const { DEFAULT_COLORS } = await import('~/lib/stage/stageLink')

const sent: { colors: string[]; read: boolean }[] = []
beforeEach(() => {
  localStorage.clear()
  sent.length = 0
  paint = x => (x < 400 ? [220, 30, 40, 255] : [30, 60, 220, 255])
  const video = HTMLMediaElement.prototype
  vi.spyOn(video, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(video, 'duration', 'get').mockReturnValue(10)
  vi.spyOn(video, 'load').mockImplementation(() => undefined)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => undefined,
    getImageData: (x: number) => ({ data: Uint8ClampedArray.from(paint(x)) }),
  } as never)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const { variables } = JSON.parse(String(init.body))
      sent.push(variables)
      const kits = variables.teamIds.length
        ? {
            by: variables.read ? 'shirts' : 'person',
            colors: Object.fromEntries(
              variables.teamIds.map((id: string, at: number) => [id, variables.colors[at]]),
            ),
          }
        : null
      return new Response(JSON.stringify({ data: { setMatchKits: kits } }))
    }),
  )
})
const matchOf = (id: string, kits: unknown = null) =>
  shallowRef({
    id,
    kits,
    teams: [{ id: 't1' }, { id: 't2' }],
    rallies: ['r1', 'r2'].map((rally, at) => ({
      id: rally,
      display_set_number: 1,
      display_ordinal: at,
      submission: { clip: { id: rally, status: 'completed' }, analysis: { status: 'completed' } },
    })),
  } as never)

it('reads the shirts and gives the colours to the other devices once', async () => {
  const scope = effectScope()
  const match = matchOf('s1')
  scope.run(() => useShirtColors(match))
  await vi.waitFor(() => expect(kitsBy('s1')).toBe('shirts'))
  const { home, away } = kitsOf('s1', DEFAULT_COLORS)
  expect(Number.parseInt(home.slice(1, 3), 16)).toBeGreaterThan(180)
  expect(Number.parseInt(away.slice(5, 7), 16)).toBeGreaterThan(180)
  match.value = { ...(match.value as object) } as never
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(sent).toEqual([expect.objectContaining({ colors: [home, away], read: true })])

  // Asked again: everything is forgotten first, then they are read anew.
  paint = x => (x < 400 ? [230, 180, 20, 255] : [30, 60, 220, 255])
  await readShirtsAgain('s1')
  await vi.waitFor(() => expect(sent).toHaveLength(3))
  expect(sent[1]).toMatchObject({ colors: [], read: false })
  expect(kitsOf('s1', DEFAULT_COLORS).home).not.toBe(home)
  scope.stop()
})

it('does not read when the server has colours', async () => {
  const scope = effectScope()
  const shirts = scope.run(() =>
    useShirtColors(matchOf('s2', { by: 'person', colors: { t1: '#ff0000', t2: '#00ff00' } })),
  )!
  expect(shirts.reading.value).toBe(false)
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(sent).toEqual([])
  scope.stop()
})

it('says so when no rally shows two different shirts', async () => {
  paint = () => [120, 120, 120, 255]
  const scope = effectScope()
  const shirts = scope.run(() => useShirtColors(matchOf('s3')))!
  await vi.waitFor(() => expect(shirts.unclear.value).toBe(true))
  expect(shirts.reading.value).toBe(false)
  noteMatchKits(null)
  scope.stop()
})
