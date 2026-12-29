import type { AnalysisFrameChunk } from '@volleyball-monitoring/contracts'
import { courtTracks } from '~/lib/twin/tracks'
import type { CourtPlayer } from '../replay/replayOverlay'
import type { CourtSide } from '../replay/replayTouches'

/** Sample the Mono route at exactly the same instant as the pose, even on a variable-rate clip. */
export function courtSeconds(
  frame: number,
  at: number,
  observed: number,
  timeline: readonly string[] | null | undefined,
  fps: number,
) {
  if (frame < 0 || !Number.isFinite(at)) return observed
  const start = Number(timeline?.[frame])
  // A paused seek can land inside a sample. Its visible pose is still the sample at its start.
  if (at === frame) return Number.isFinite(start) ? start / 1_000_000 : observed
  const other = Number(timeline?.[at < frame ? frame - 1 : frame + 1])
  const duration = at < frame ? start - other : other - start
  if (Number.isFinite(duration) && duration > 0)
    return (start + (at - frame) * duration) / 1_000_000
  return fps > 0 && Number.isFinite(fps) ? at / fps : observed
}

/** Each court keeps only the two fitted samples needed by the next screen refresh. */
export function createCourtSampler() {
  let source: AnalysisFrameChunk | null = null
  let teams: ReadonlyMap<number, CourtSide> | undefined
  const cache = new Map<number, CourtPlayer[]>()
  return (
    chunk: AnalysisFrameChunk | null,
    frame: number,
    at: number,
    sides: ReadonlyMap<number, CourtSide>,
  ): CourtPlayer[] => {
    if (chunk !== source || sides !== teams) {
      source = chunk
      teams = sides
      cache.clear()
    }
    if (!chunk || frame < 0) return []
    for (const i of cache.keys()) if (Math.abs(i - frame) > 1) cache.delete(i)
    function sample(i: number) {
      const players = cache.get(i) ?? courtTracks(chunk, i, sides)
      cache.set(i, players)
      return players
    }
    const current = sample(frame)
    const share = Math.abs(at - frame)
    if (!(share > 0 && share <= 1) || !current.length) return current
    const next = sample(at < frame ? frame - 1 : frame + 1)
    // Only interpolate existing tracks. Do not invent a position outside this chunk or across a gap.
    return current.map(player => {
      const to = next.find(q => q.trackId === player.trackId && q.side === player.side)
      if (!to) return player
      return {
        ...player,
        x: player.x + (to.x - player.x) * share,
        y: player.y + (to.y - player.y) * share,
      }
    })
  }
}
