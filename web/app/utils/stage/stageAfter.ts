import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageAfter, StageScene } from '~/lib/stage/stageLink'
import { playableRallies } from './stagePresentation'

/** What follows when a replay has ended. The last picture never just stays. */

const WORDS: Record<StageAfter, { label: string; title: string }> = {
  match: { label: '回直播', title: '播完回到直播' },
  score: { label: '比分', title: '播完停在比分畫面' },
  next: { label: '下一球', title: '播完接著播下一球' },
  repeat: { label: '重播', title: '播完從頭再播' },
}

/** Only what makes sense: without a live picture nothing can go back to it, and a reel has no next. */
export function afterChoices(kind: StageScene['kind'], live: boolean, automatic = false) {
  const values: StageAfter[] = [
    ...(live || automatic ? (['match'] as const) : []),
    'score',
    ...(kind === 'rally' ? (['next'] as const) : []),
    'repeat',
  ]
  return values.map(value => ({
    value,
    ...(value === 'match' && automatic
      ? { label: '回自動導播', title: '播完回到自動導播' }
      : WORDS[value]),
  }))
}

/** What was chosen, or the first choice when that is not possible here. */
export function afterFor(
  chosen: StageAfter,
  kind: StageScene['kind'],
  live: boolean,
  automatic = false,
): StageAfter {
  const choices = afterChoices(kind, live, automatic).map(choice => choice.value)
  return choices.includes(chosen) ? chosen : choices[0]!
}

/** The rally after this one, also over the end of a set. */
export function rallyAfter(match: CoachMatchState['match'], scene: StageScene): StageScene | null {
  if (scene.kind !== 'rally') return null
  const list = playableRallies(match)
  const at = list.findIndex(rally => rally.id === scene.rallyId)
  const next = at < 0 ? undefined : list[at + 1]
  return next ? { kind: 'rally', rallyId: next.id } : null
}

/** Where the big screen rests when nothing else follows. */
export const restScene = (live: boolean, automatic: boolean): StageScene => ({
  kind: automatic ? 'auto' : live ? 'live' : 'sets',
})

/** 「精華播完了」, for the director. */
export function doneText(scene: StageScene) {
  return scene.kind === 'reel'
    ? '精華播完了'
    : scene.kind === 'rally'
      ? '這一球播完了'
      : '整場播完了'
}
