import type { PrismaClient } from '@volleyball-monitoring/db'

/** Seconds from the start of the clip, then metres along, across and above the court. */
export type BallTrackPoint = [number, number, number, number]
const STEP_S = 1 / 32
/** A whole match, and some rallies of another one. */
const KEPT = 400
/** Every page that asks shares these: a whole match of analyses at once would fill the memory. */
const READ_AT_ONCE = 3
const MAXIMUM_BYTES = 128 * 1024 * 1024

/** The measured way of the ball, thinned out for drawing. */
export function parseBallTrack(domain: unknown, fps: number): BallTrackPoint[] | null {
  const track = (
    domain as {
      extensions?: {
        ball_trajectory_3d?: { axes?: unknown; frames?: unknown; calculated?: unknown }
      }
    } | null
  )?.extensions?.ball_trajectory_3d
  if (
    !Array.isArray(track?.frames) ||
    JSON.stringify(track.axes) !== '["frame_index","along_court_m","across_court_m","height_m"]' ||
    !(fps > 0)
  )
    return null
  // Stretches that nobody saw were worked out for the replay. They tell nothing about a landing.
  const unseen = (Array.isArray(track.calculated) ? track.calculated : []) as [number, number][]
  const points: BallTrackPoint[] = []
  let last = -1
  for (const row of track.frames as unknown[]) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isFinite)) continue
    const [frame, along, across, height] = row as BallTrackPoint
    if (unseen.some(([from, to]) => frame >= from && frame <= to)) continue
    const at = frame / fps
    if (at - last < STEP_S - 0.001) continue
    last = at
    points.push([Math.round(at * 1_000) / 1_000, along, across, height])
  }
  return points.length > 1 ? points : null
}

export function createBallTrackReader(
  database: PrismaClient,
  read: (asset: { bucket: string; objectKey: string }) => Promise<unknown>,
) {
  const known = new Map<string, BallTrackPoint[] | null>()
  const reading = new Map<string, Promise<BallTrackPoint[] | null>>()
  const waiting: Array<() => void> = []
  let busy = 0
  async function inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (busy >= READ_AT_ONCE) await new Promise<void>(resolve => waiting.push(resolve))
    else busy += 1
    try {
      return await work()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else busy -= 1
    }
  }
  return async (analysisRunId: string): Promise<BallTrackPoint[] | null> => {
    if (known.has(analysisRunId)) return known.get(analysisRunId)!
    // Several pages that ask at once share one reading.
    const running = reading.get(analysisRunId)
    if (running) return running
    const started = inTurn(() => readTrack(analysisRunId)).finally(() =>
      reading.delete(analysisRunId),
    )
    reading.set(analysisRunId, started)
    return started
  }
  async function readTrack(analysisRunId: string): Promise<BallTrackPoint[] | null> {
    const run = await database.analysisRun.findUnique({
      where: { id: analysisRunId },
      select: {
        rawAnalysisDataAsset: { select: { bucket: true, objectKey: true, byteLength: true } },
        analysisDataManifest: { select: { fpsNum: true, fpsDen: true } },
      },
    })
    if (!run?.rawAnalysisDataAsset || !run.analysisDataManifest) return null
    if (Number(run.rawAnalysisDataAsset.byteLength ?? 0) > MAXIMUM_BYTES) return null
    const { fpsNum, fpsDen } = run.analysisDataManifest
    const track = parseBallTrack(await read(run.rawAnalysisDataAsset), fpsNum / fpsDen)
    known.set(analysisRunId, track)
    if (known.size > KEPT) known.delete(known.keys().next().value!)
    return track
  }
}
