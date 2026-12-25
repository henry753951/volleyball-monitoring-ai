import type { InjectionKey, Ref } from 'vue'
/** What the big screen shows, and how the director's window tells it. */

export type StageReelKind = 'best' | 'spikes' | 'aces' | 'long'

/** One half of a split screen. */
export type StagePane =
  | { kind: 'live' }
  | { kind: 'rally'; rallyId: string }
  | { kind: 'sets' }
  | { kind: 'teams' }
  | { kind: 'leaders' }
/** How replays run. It changes at once, also for what is on air. */
export interface StagePlayback {
  /** After the last rally of a match that is played back. */
  matchEnd: 'loop' | 'stop'
  /** After a single rally or a reel: again until something else goes on air, the match, or stay. */
  after: 'repeat' | 'match' | 'hold'
  rate: 1 | 0.5 | 0.25
}
export const DEFAULT_PLAYBACK: StagePlayback = { matchEnd: 'loop', after: 'match', rate: 1 }

export type StageScene =
  | { kind: 'split'; left: StagePane; right: StagePane }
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

/** Which corner the score has; graphics keep out of its way. */
export const STAGE_CORNER: InjectionKey<Ref<string>> = Symbol('stage-corner')

export interface StageCue {
  id: string
  /** Changes only when something is put on air, not when an option changes. */
  sceneId: string
  scene: StageScene
  scorebug: boolean
  /** The side of the score in the corner; footage often has its own score on one side. */
  corner: 'left' | 'right'
  /** Play every newly analysed rally once, then go back to the match. */
  autoReplay: boolean
  /** The colour of each kit; it marks a team everywhere on the big screen. */
  colors: TeamColors
  layers: StageLayers
  playback: StagePlayback
  /** The match that is played back goes on from this rally; a new id asks for it again. */
  start: { rallyId: string; id: string } | null
  /** When the scene was put on air, so a replay is not played again long after it. */
  takenAt: number
}

/** What the analysis draws over a replay. A live picture has no analysis yet. */
export interface StageLayers {
  on: boolean
  ball: boolean
  boxes: boolean
  names: boolean
}
export const DEFAULT_LAYERS: StageLayers = { on: true, ball: true, boxes: false, names: true }

/** A picture that is about one hit: only its player is marked. */
export interface StageFocus {
  player: { id: string; jersey: string; name: string } | null
  trackId: number | null
  /** The hit, in seconds of the clip. */
  at: number
}

/** What is really on the big screen. It differs from the cue once a replay has ended. */
export interface StageAir {
  /** The cue it belongs to. */
  sceneId: string
  scene: StageScene
  at: number
}

export type StageClipState = 'none' | 'loading' | 'ready' | 'failed'

/** Measured on the big screen, once a second. `null` means there is nothing to measure. */
export interface StageHealth {
  fps: number | null
  /** Frames that came too late in the last 5 seconds. */
  late: number
  /** Video frames the decoder skipped in the last 5 seconds. */
  dropped: number
  bufferS: number | null
  bitrateKbps: number | null
  /** Speed of the line while the live stream loads. */
  downKbps: number | null
  /** From the server receiving a picture until it is seen here. */
  liveDelayS: number | null
  /** The part of it that the player keeps in stock. */
  liveBufferS?: number | null
  /** When the server received the picture that is seen now. */
  liveShownAt?: number | null
  /** The scene that was taken or prepared last and still has to load. */
  clipState: StageClipState
  clipProgress: number
  /** That scene waits to go on air by itself. */
  clipWaiting: boolean
  /** 0 draws everything; every step up leaves something out on a busy computer. */
  level: number
  sceneId: string
  size: { width: number; height: number }
  hidden: boolean
  fullscreen: boolean
  at: number
}

/** A small copy of the picture on air for the director's monitor. */
export interface StagePictureMessage {
  type: 'picture'
  jpeg: ArrayBuffer
  /** What the score needs to agree with the picture. */
  rallyId: string | null
  decided: boolean
  live: boolean
}

/** A window that is still open on an older version ignores the types it does not know. */
export type StageMessage =
  | { type: 'cue'; cue: StageCue }
  | { type: 'hello' }
  | { type: 'alive'; showing: string; air?: StageAir }
  | { type: 'bye' }
  | { type: 'ask' }
  | { type: 'ack'; id: string; at: number }
  | { type: 'prepare'; scene: StageScene | null }
  | { type: 'layers'; layers: StageLayers }
  | { type: 'health'; health: StageHealth }
  | { type: 'failed'; scene: StageScene }
  | { type: 'watch' }
  | StagePictureMessage

export const DEFAULT_CUE: StageCue = {
  id: 'start',
  sceneId: 'start',
  scene: { kind: 'live' },
  scorebug: true,
  corner: 'left',
  autoReplay: true,
  colors: DEFAULT_COLORS,
  layers: DEFAULT_LAYERS,
  playback: DEFAULT_PLAYBACK,
  start: null,
  takenAt: 0,
}

const SCENE_KINDS = new Set([
  'split',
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

export function parseStageLayers(value: unknown): StageLayers {
  const layers = (value && typeof value === 'object' ? value : {}) as Partial<StageLayers>
  const pick = (key: keyof StageLayers) =>
    typeof layers[key] === 'boolean' ? layers[key] : DEFAULT_LAYERS[key]
  return { on: pick('on'), ball: pick('ball'), boxes: pick('boxes'), names: pick('names') }
}

function parsePane(value: unknown): StagePane | null {
  const pane = value as Partial<{ kind: string; rallyId: string }> | null
  if (pane?.kind === 'rally')
    return typeof pane.rallyId === 'string' ? { kind: 'rally', rallyId: pane.rallyId } : null
  return pane?.kind === 'live' ||
    pane?.kind === 'sets' ||
    pane?.kind === 'teams' ||
    pane?.kind === 'leaders'
    ? { kind: pane.kind }
    : null
}
function parsePlayback(value: unknown): StagePlayback {
  const playback = (value ?? {}) as Partial<StagePlayback>
  return {
    matchEnd: playback.matchEnd === 'stop' ? 'stop' : 'loop',
    after: playback.after === 'hold' || playback.after === 'repeat' ? playback.after : 'match',
    rate: playback.rate === 0.5 || playback.rate === 0.25 ? playback.rate : 1,
  }
}

export function parseStageScene(value: unknown): StageScene | null {
  const scene = value as Record<string, unknown> | null | undefined
  if (!scene || typeof scene !== 'object' || !SCENE_KINDS.has(String(scene.kind))) return null
  if (scene.kind === 'split' && !(parsePane(scene.left) && parsePane(scene.right))) return null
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
  return value as StageScene
}

export function parseStageCue(value: unknown): StageCue | null {
  if (!value || typeof value !== 'object') return null
  const cue = value as Partial<StageCue>
  const scene = parseStageScene(cue.scene)
  if (typeof cue.id !== 'string' || !scene) return null
  return {
    id: cue.id,
    sceneId: typeof cue.sceneId === 'string' ? cue.sceneId : cue.id,
    scene,
    scorebug: cue.scorebug !== false,
    corner: cue.corner === 'right' ? 'right' : 'left',
    autoReplay: cue.autoReplay !== false,
    colors: {
      home: parseColor(cue.colors?.home, DEFAULT_COLORS.home),
      away: parseColor(cue.colors?.away, DEFAULT_COLORS.away),
    },
    layers: parseStageLayers(cue.layers),
    playback: parsePlayback(cue.playback),
    start:
      typeof cue.start?.rallyId === 'string' && typeof cue.start.id === 'string'
        ? { rallyId: cue.start.rallyId, id: cue.start.id }
        : null,
    takenAt: typeof cue.takenAt === 'number' ? cue.takenAt : 0,
  }
}

export function parseStageAir(value: unknown): StageAir | null {
  const air = value as Partial<StageAir> | null
  const scene = parseStageScene(air?.scene)
  return scene && typeof air?.sceneId === 'string'
    ? { sceneId: air.sceneId, scene, at: typeof air.at === 'number' ? air.at : 0 }
    : null
}

/** Longer than any replay or reel should still be on screen after a reload. */
const REPLAY_OVER_MS = { rally: 45_000, reel: 90_000 }

/**
 * What a big screen that just opened has to show. A replay ends by itself, so an old one must not
 * be played to the audience a second time.
 */
export function openingScene(cue: StageCue, air: StageAir | null, now: number): StageScene {
  const current = air?.sceneId === cue.sceneId ? air : { scene: cue.scene, at: cue.takenAt }
  const { scene } = current
  if (scene.kind !== 'rally' && scene.kind !== 'reel') return scene
  return now - current.at < REPLAY_OVER_MS[scene.kind] ? scene : { kind: 'live' }
}

/** Scenes that fill the screen with a picture; the others are played on the court. */
export function isPictureScene(scene: StageScene) {
  return scene.kind === 'live' || scene.kind === 'rally' || scene.kind === 'reel'
}

export function sameScene(left: StageScene, right: StageScene) {
  return JSON.stringify(left) === JSON.stringify(right)
}
