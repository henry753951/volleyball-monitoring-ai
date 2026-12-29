import { ANALYSIS_BALL_FLAG, type AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { fit } from './refine'
import { courtPlayersAt } from '~/utils/replay/replayOverlay'
import type { CourtSide } from '~/utils/replay/replayTouches'
export type BallFrames = AnalysisFrameChunk | readonly AnalysisFrameChunk[]
/** The piece of the analysis that holds this frame. */
export function chunkAt(source: BallFrames | null | undefined, index: number) {
  if (!source) return
  const all = 'frameCount' in source ? [source] : source
  return all.find(item => {
    const start = Number(item.startFrameIndex)
    return index >= start && index < start + item.frameCount
  })
}
export function videoBall(source: BallFrames | null | undefined, index: number | undefined) {
  if (index == null) return
  const chunk = chunkAt(source, index)
  if (!chunk) return
  const i = index - Number(chunk.startFrameIndex)
  const p = chunk.ballFramePositions[i]
  if (p && (chunk.ballFlags[i] ?? 0) & ANALYSIS_BALL_FLAG.framePosition)
    return { x: p.x / 65535, y: p.y / 65535 }
}

/** Stabilise the drawing separately from the authoritative court positions. */
export function courtTracks(
  chunk: AnalysisFrameChunk | null,
  frame: number,
  sides: ReadonlyMap<number, CourtSide>,
) {
  if (!chunk) return []
  const rows = Array.from({ length: 11 }, (_, i) => courtPlayersAt(chunk, frame + i - 5, sides))
  return rows[5]!.map(player => {
    const samples = [{ t: 0, ...player }]
    for (const sign of [-1, 1])
      for (let t = 1; t <= 5; t++) {
        const q = rows[5 + sign * t]!.find(p => p.trackId === player.trackId)
        if (!q) break
        samples.push({ t: sign * t, ...q })
      }
    const axis = (key: 'x' | 'y', scale: number) =>
      fit(
        samples.map(s => ({ t: s.t, v: s[key] })),
        scale,
      )
    return { ...player, x: axis('x', 0.021), y: axis('y', 0.063) }
  })
}
