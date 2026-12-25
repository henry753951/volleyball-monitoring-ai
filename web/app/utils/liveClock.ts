/**
 * The difference between the clock of the server and that of this computer. The answers only carry
 * whole seconds, but many of them narrow the difference down to a few hundredths.
 */
export function createServerClock(kept = 120) {
  const samples: number[] = []
  return {
    /** `date` as the server wrote it, `at` when the answer began to arrive here. */
    sample(date: string | null | undefined, at: number) {
      const second = date ? Date.parse(date) : Number.NaN
      if (!Number.isFinite(second) || !Number.isFinite(at)) return
      samples.push(second - at)
      if (samples.length > kept) samples.shift()
    },
    /** To be added to the local time, in milliseconds; null until enough is known. */
    offset() {
      if (samples.length < 4) return null
      // The server time lies between the second it wrote and the next one.
      const least = Math.max(...samples)
      const most = Math.min(...samples) + 1_000
      return (least + most) / 2
    },
  }
}

export interface LiveDelay {
  /** From the server receiving a picture until it is seen here, in seconds. */
  totalS: number
  /** The part of it that is already here and waits to be played. */
  bufferS: number
  /** When the server received the picture that is seen now. */
  shownAt: number
}

/** Null when the stream does not say when its pictures came in. */
export function liveDelay(facts: {
  playingDate: Date | null
  now: number
  offset: number | null
  ahead: number
}): LiveDelay | null {
  if (!facts.playingDate || facts.offset === null) return null
  const shownAt = facts.playingDate.getTime()
  const totalS = (facts.now + facts.offset - shownAt) / 1_000
  if (!(totalS > 0) || totalS > 3_600) return null
  return { totalS, bufferS: Math.min(totalS, Math.max(0, facts.ahead)), shownAt }
}
