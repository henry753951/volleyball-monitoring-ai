export function selectDisplayAnalysis<T extends { status: string }>(
  current: T | null | undefined,
  previous: T | null | undefined,
  reused: T | null | undefined = null,
) {
  if (current?.status === 'COMPLETED') return { analysis: current, source: 'current' as const }
  if (reused?.status === 'COMPLETED') return { analysis: reused, source: 'reused' as const }
  if (previous?.status === 'COMPLETED') return { analysis: previous, source: 'previous' as const }
  return { analysis: null, source: null }
}

/**
 * The film and the analysis that a page shows of a rally. They belong together: the film of a new
 * cut is ready before its analysis, and the old analysis does not fit it.
 */
export function displayResult<Run extends { status: string }, Clip>(submission: {
  analysisRuns: Run[]
  analysisSourceRun: Run | null
  clipJobs: Clip[]
  supersedes: { analysisRuns: Run[]; clipJobs: Clip[] } | null
}) {
  const shown = selectDisplayAnalysis(
    submission.analysisRuns[0],
    submission.supersedes?.analysisRuns[0],
    submission.analysisSourceRun,
  )
  const [own, before] = [submission.clipJobs[0], submission.supersedes?.clipJobs[0]]
  return {
    ...shown,
    clip: (shown.source === 'previous' ? (before ?? own) : (own ?? before)) ?? null,
  }
}
