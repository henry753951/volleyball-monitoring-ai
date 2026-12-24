/** What the big screen shows, and how the director's window tells it. */

export type StageReelKind = 'best' | 'spikes' | 'aces' | 'long'

export type StageScene =
  | { kind: 'live' }
  | { kind: 'card' }
  | { kind: 'sets' }
  | { kind: 'teams' }
  | { kind: 'flow'; setNumber: number | null }
  | { kind: 'leaders' }
  | { kind: 'player'; rosterEntryId: string }
  | { kind: 'rally'; rallyId: string }
  | {
      kind: 'reel'
      reel: StageReelKind
      setNumber: number | null
      rosterEntryId: string | null
    }

export interface TeamColors {
  home: string
  away: string
}
export const DEFAULT_COLORS: TeamColors = { home: '#3d8bff', away: '#ff6242' }

export interface StageCue {
  id: string
  /** Changes only when something is put on air, not when an option changes. */
  sceneId: string
  scene: StageScene
  scorebug: boolean
  /** Play every newly analysed rally once, then go back to the match. */
  autoReplay: boolean
  /** The colour of each kit; it marks a team everywhere on the big screen. */
  colors: TeamColors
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
  colors: DEFAULT_COLORS,
}

const SCENE_KINDS = new Set([
  'live',
  'card',
  'sets',
  'teams',
  'flow',
  'leaders',
  'player',
  'rally',
  'reel',
])
const REEL_KINDS = new Set(['best', 'spikes', 'aces', 'long'])
const isNumberOrNull = (value: unknown) => value === null || typeof value === 'number'

export function stageChannelName(matchId: string) {
  return `vollyai-stage:${matchId}`
}

const HEX = /^#[0-9a-f]{6}$/i
function parseColor(value: unknown, fallback: string) {
  return typeof value === 'string' && HEX.test(value) ? value : fallback
}

export function parseStageCue(value: unknown): StageCue | null {
  if (!value || typeof value !== 'object') return null
  const cue = value as Partial<StageCue>
  const scene = cue.scene as Record<string, unknown> | undefined
  if (typeof cue.id !== 'string' || !scene || !SCENE_KINDS.has(String(scene.kind))) return null
  if (scene.kind === 'player' && typeof scene.rosterEntryId !== 'string') return null
  if (scene.kind === 'rally' && typeof scene.rallyId !== 'string') return null
  if (scene.kind === 'flow' && !isNumberOrNull(scene.setNumber)) return null
  if (
    scene.kind === 'reel' &&
    (!REEL_KINDS.has(String(scene.reel)) ||
      !isNumberOrNull(scene.setNumber) ||
      (scene.rosterEntryId !== null && typeof scene.rosterEntryId !== 'string'))
  )
    return null
  return {
    id: cue.id,
    sceneId: typeof cue.sceneId === 'string' ? cue.sceneId : cue.id,
    scene: cue.scene as StageScene,
    scorebug: cue.scorebug !== false,
    autoReplay: cue.autoReplay !== false,
    colors: {
      home: parseColor(cue.colors?.home, DEFAULT_COLORS.home),
      away: parseColor(cue.colors?.away, DEFAULT_COLORS.away),
    },
  }
}

/** Scenes that fill the screen with a picture; the others are played on the court. */
export function isPictureScene(scene: StageScene) {
  return scene.kind === 'live' || scene.kind === 'rally' || scene.kind === 'reel'
}

export function sameScene(left: StageScene, right: StageScene) {
  return JSON.stringify(left) === JSON.stringify(right)
}
