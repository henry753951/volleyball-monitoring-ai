/** What the big screen shows, and how the director's window tells it. */

export type StageScene =
  | { kind: 'live' }
  | { kind: 'card' }
  | { kind: 'sets' }
  | { kind: 'teams' }
  | { kind: 'player'; rosterEntryId: string }
  | { kind: 'rally'; rallyId: string }

export interface StageCue {
  id: string
  /** Changes only when something is put on air, not when an option changes. */
  sceneId: string
  scene: StageScene
  scorebug: boolean
  /** Play every newly analysed rally once, then go back to the match. */
  autoReplay: boolean
}

export type StageMessage =
  | { type: 'cue'; cue: StageCue }
  | { type: 'hello' }
  | { type: 'alive'; showing: string }
  | { type: 'bye' }

export const DEFAULT_CUE: StageCue = {
  id: 'start',
  sceneId: 'start',
  scene: { kind: 'live' },
  scorebug: true,
  autoReplay: true,
}

const SCENE_KINDS = new Set(['live', 'card', 'sets', 'teams', 'player', 'rally'])

export function stageChannelName(matchId: string) {
  return `vollyai-stage:${matchId}`
}

export function parseStageCue(value: unknown): StageCue | null {
  if (!value || typeof value !== 'object') return null
  const cue = value as Partial<StageCue>
  const scene = cue.scene as Record<string, unknown> | undefined
  if (typeof cue.id !== 'string' || !scene || !SCENE_KINDS.has(String(scene.kind))) return null
  if (scene.kind === 'player' && typeof scene.rosterEntryId !== 'string') return null
  if (scene.kind === 'rally' && typeof scene.rallyId !== 'string') return null
  return {
    id: cue.id,
    sceneId: typeof cue.sceneId === 'string' ? cue.sceneId : cue.id,
    scene: cue.scene as StageScene,
    scorebug: cue.scorebug !== false,
    autoReplay: cue.autoReplay !== false,
  }
}

export function sameScene(left: StageScene, right: StageScene) {
  return JSON.stringify(left) === JSON.stringify(right)
}
