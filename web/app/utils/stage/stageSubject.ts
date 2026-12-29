import type { StageScene } from '~/lib/stage/stageLink'

/** Whom a scene is about: two scenes of the same player follow each other without the doors. */
export function subjectOf(scene: StageScene): string | null {
  return 'rosterEntryId' in scene ? scene.rosterEntryId : null
}
export function sameSubject(one: StageScene, other: StageScene) {
  const subject = subjectOf(one)
  return subject !== null && subject === subjectOf(other)
}

type RoutesShow = Extract<StageScene, { kind: 'routes' }>['show']
const ALL: Record<RoutesShow, string> = {
  all: '全部球路',
  serve: '每一個發球',
  spike: '每一個殺球',
  won: '得分的球',
}
const OWN: Record<RoutesShow, string> = {
  all: '球路',
  serve: '發球',
  spike: '殺球',
  won: '得分的球',
}
/** 「19 號 球路」; only without a chosen player it is about all of them. */
export function routesTitle(show: RoutesShow, jersey: string | null | undefined) {
  return jersey ? `${jersey} 號 ${OWN[show]}` : ALL[show]
}
