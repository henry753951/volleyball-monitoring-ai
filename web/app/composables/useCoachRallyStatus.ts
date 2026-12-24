export interface CoachRallyStatus {
  setNumber: number
  rallyOrdinal: number
  contactCount: number
  previousRallyId: string | null
  nextRallyId: string | null
  /** 「殺球得分 12 / 74」 when the coach steps through a filtered list. */
  filter: string | null
}

/** What the bar under a replay shows. The page writes it once per rally, never per frame. */
export function useCoachRallyStatus() {
  return useState<CoachRallyStatus | null>('coach-rally-status', () => null)
}
