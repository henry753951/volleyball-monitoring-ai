import { DEFAULT_REEL_RULES, parseReelRules, type ReelRules } from '~/utils/director/reelRules'
import type { InjectionKey, Ref } from 'vue'
import {
  validDistribution,
  validConnections,
  validAttackers,
  type ConnectionsScene,
  type AttackersScene,
  type DistributionScene,
} from '~/utils/stage/stageDistribution'
import { validBalls, type PlayerBalls } from '~/utils/stage/stageBalls'
import type { CoachRally } from '../coach/coachDomain'

/** What the big screen shows, and how the director's window tells it. */

export type StageReelKind = 'best' | 'spikes' | 'blocks' | 'aces' | 'sideout' | 'faults' | 'long'

/** After a single rally or a reel: the live picture, the score, the next rally, or the same again. */
export type StageAfter = 'match' | 'score' | 'next' | 'repeat'
const AFTER: readonly unknown[] = ['match', 'score', 'next', 'repeat'] satisfies StageAfter[]

/** How replays run. It changes at once, also for what is on air. */
export interface StagePlayback {
  /** After the last rally of a match that is played back: from the start, or on to the score. */
  matchEnd: 'loop' | 'stop'
  /** What is not possible for the picture on air is replaced, see `afterFor`. */
  after: StageAfter
  rate: 1 | 0.5 | 0.25
}
export const DEFAULT_PLAYBACK: StagePlayback = { matchEnd: 'loop', after: 'match', rate: 1 }

export type StageScene =
  | { kind: 'live' }
  /** The automatic programme: rally after rally, and the score while it waits. */
  | { kind: 'auto' }
  | { kind: 'card' }
  | { kind: 'sets' }
  | { kind: 'teams' }
  | DistributionScene
  | ConnectionsScene
  | AttackersScene
  | { kind: 'flow'; setNumber: number | null }
  /** Of the whole match without a number. */
  | { kind: 'leaders'; setNumber?: number | null }
  /** Where balls come down: attacks or serves, or where a team loses its points. */
  | {
      kind: 'zones'
      side: 'home' | 'away'
      rosterEntryId: string | null
      show: 'attack' | 'serve' | 'weak'
      /** Thirty-six parts instead of nine. */
      fine?: boolean
    }
  /** Every ball in the air at once. */
  | {
      kind: 'routes'
      side: 'home' | 'away' | null
      rosterEntryId: string | null
      show: 'all' | 'serve' | 'spike' | 'won'
    }
  /** Without a choice: serves and attacks. */
  | { kind: 'speeds'; show?: 'serve' | 'spike'; setNumber?: number | null }
  /** With `balls` what they set or attacked lies beside them, to choose from. */
  | { kind: 'player'; rosterEntryId: string; balls?: PlayerBalls }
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

/** Between two rallies: closes the doors, swaps, opens them. A reel that begins shows its title. */
export const STAGE_COVER: InjectionKey<
  (rally: CoachRally, swap: () => void, label?: string, begins?: boolean) => Promise<void>
> = Symbol('stage-cover')

/** Which corner the score has; graphics keep out of its way. */
export const STAGE_CORNER: InjectionKey<Ref<string>> = Symbol('stage-corner')

/** Counts the serves that were seen on the picture, for the ball on the scoreboard. */
export const STAGE_SERVED: InjectionKey<Ref<number>> = Symbol('stage-served')

/** Puts what was pressed on a board on air: at the desk, or on the big screen itself. */
export const STAGE_JUMP: InjectionKey<(scene: StageScene) => void> = Symbol('stage-jump')

/** Local to a director's on-air player while the queued monitor covers it. */
export const STAGE_PREVIEW_HIDDEN: InjectionKey<Readonly<Ref<boolean>>> =
  Symbol('stage-preview-hidden')
/**
 * A phone shows the programme in a small picture and gives a page little memory; Safari loads it
 * anew when that is used up. Then only the film that is seen is loaded, and nothing stands ready.
 */
export const STAGE_LEAN: InjectionKey<Readonly<Ref<boolean>>> = Symbol('stage-lean')

export interface StageCue {
  id: string
  /** Changes only when something is put on air, not when an option changes. */
  sceneId: string
  scene: StageScene
  scorebug: boolean
  /** The side of the score in the corner; footage often has its own score on one side. */
  corner: 'left' | 'right'
  /** The programme runs by itself. What the desk puts on air comes in between and then it goes on. */
  automatic: boolean
  /** A score that a person typed in, instead of the one that was counted. Only shown, never saved. */
  score: ShownScore | null
  /** The colour of each kit; it marks a team everywhere on the big screen. */
  colors: TeamColors
  layers: StageLayers
  playback: StagePlayback
  /** Which rallies are kept for the best-of reel. */
  reel: ReelRules
  /** The match that is played back goes on from this rally; a new id asks for it again. */
  start: { rallyId: string; id: string } | null
  /** When the scene was put on air, so a replay is not played again long after it. */
  takenAt: number
}

/**
 * What a person adds to the counted score of a set, or takes away. A set that is being played goes
 * on counting from there; the rallies before `from` keep the score they had.
 */
export interface ShownScore {
  sets: readonly { number: number; home: number; away: number; from: number }[]
}
const MOST_SETS = 5
const MOST_POINTS = 99
export function parseShownScore(value: unknown): ShownScore | null {
  const sets = (value as Partial<ShownScore> | null | undefined)?.sets
  if (!Array.isArray(sets) || !sets.length || sets.length > MOST_SETS) return null
  const whole = (number: unknown) =>
    Number.isInteger(number) && Math.abs(number as number) <= MOST_POINTS
  return sets.every(set => [set?.number, set?.home, set?.away, set?.from].every(whole))
    ? { sets: sets.map(({ number, home, away, from }) => ({ number, home, away, from })) }
    : null
}

/** What the analysis draws over a replay. A live picture has no analysis yet. */
export interface StageLayers {
  on: boolean
  ball: boolean
  boxes: boolean
  names: boolean
  /** The model of the court in the corner. */
  court: boolean
  courtSize: 'small' | 'medium' | 'large'
  /** Its camera walks around it with the ball. */
  courtTurn: boolean
  /** Across from the score, or at the foot on that side. */
  courtPlace: 'top' | 'bottom'
  /** How fast serves and attacks were. */
  speed: boolean
  /** The same on both sides: above the names of the teams, or halfway up. */
  speedPlace: 'bottom' | 'middle'
  /** The court as it was found in the picture. */
  lines: boolean
  /** Which hits are named in a reel: the one that decided the point, every one, or none. */
  reelHits: 'deciding' | 'all' | 'none'
}
/** The layers that are only on or off. */
export type StageSwitch = {
  [Key in keyof StageLayers]: StageLayers[Key] extends boolean ? Key : never
}[keyof StageLayers]
export const DEFAULT_LAYERS: StageLayers = {
  on: true,
  ball: true,
  boxes: false,
  names: true,
  court: true,
  courtSize: 'medium',
  courtTurn: true,
  courtPlace: 'top',
  speed: true,
  speedPlace: 'bottom',
  lines: true,
  reelHits: 'deciding',
}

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
  /** What has just been played to its end, so that this scene came by itself. */
  done?: StageScene | null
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

/** What plays on the big screen and how far it is, so the desk can stop it and move in it. */
export interface StageTransport {
  /** `live` runs by itself and `still` has nothing that plays. */
  kind: 'rally' | 'reel' | 'match' | 'live' | 'still'
  rallyId: string | null
  /** Seconds of the clip on screen. */
  at: number
  duration: number
  paused: boolean
  /** It stands on its last picture. */
  ended: boolean
  /** Of a reel or a whole match: which clip this is, from 0, and of how many. */
  part: number
  parts: number
}
export const NO_TRANSPORT: StageTransport = {
  kind: 'still',
  rallyId: null,
  at: 0,
  duration: 0,
  paused: false,
  ended: false,
  part: 0,
  parts: 1,
}
export type StageControl =
  /** `again` starts it over like a new scene, with its entrance. */
  { action: 'toggle' | 'restart' | 'again' | 'previous' | 'next' } | { action: 'seek'; at: number }
/** What every scene that plays something offers. */
export interface StagePlayer {
  control: (control: StageControl) => void
  transport: () => StageTransport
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
  | { type: 'control'; control: StageControl }
  | { type: 'transport'; transport: StageTransport }
  | StagePictureMessage

export const DEFAULT_CUE: StageCue = {
  id: 'start',
  sceneId: 'start',
  scene: { kind: 'live' },
  scorebug: true,
  corner: 'left',
  automatic: false,
  score: null,
  colors: DEFAULT_COLORS,
  layers: DEFAULT_LAYERS,
  playback: DEFAULT_PLAYBACK,
  reel: DEFAULT_REEL_RULES,
  start: null,
  takenAt: 0,
}

const SCENE_KINDS = new Set([
  'live',
  'auto',
  'card',
  'sets',
  'teams',
  'distribution',
  'connections',
  'attackers',
  'flow',
  'leaders',
  'zones',
  'routes',
  'speeds',
  'player',
  'rally',
  'reel',
])
const REEL_KINDS = new Set(['best', 'spikes', 'blocks', 'aces', 'sideout', 'faults', 'long'])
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
  const pick = (key: StageSwitch) =>
    typeof layers[key] === 'boolean' ? layers[key] : DEFAULT_LAYERS[key]
  const one = <Key extends 'courtSize' | 'courtPlace' | 'speedPlace' | 'reelHits'>(
    key: Key,
    known: readonly StageLayers[Key][],
  ) => (known.includes(layers[key]!) ? layers[key]! : DEFAULT_LAYERS[key])
  return {
    on: pick('on'),
    ball: pick('ball'),
    boxes: pick('boxes'),
    names: pick('names'),
    court: pick('court'),
    courtSize: one('courtSize', ['small', 'medium', 'large']),
    courtTurn: pick('courtTurn'),
    courtPlace: one('courtPlace', ['top', 'bottom']),
    speed: pick('speed'),
    speedPlace: one('speedPlace', ['bottom', 'middle']),
    lines: pick('lines'),
    reelHits: one('reelHits', ['deciding', 'all', 'none']),
  }
}

export function parsePlayback(value: unknown): StagePlayback {
  const playback = (value ?? {}) as Partial<StagePlayback>
  return {
    matchEnd: playback.matchEnd === 'stop' ? 'stop' : 'loop',
    after: AFTER.includes(playback.after) ? playback.after! : DEFAULT_PLAYBACK.after,
    rate: playback.rate === 0.5 || playback.rate === 0.25 ? playback.rate : 1,
  }
}

export function parseStageScene(value: unknown): StageScene | null {
  const scene = value as Record<string, unknown> | null | undefined
  if (
    !scene ||
    typeof scene !== 'object' ||
    typeof scene.kind !== 'string' ||
    !SCENE_KINDS.has(scene.kind)
  )
    return null
  if (scene.kind === 'connections') return validConnections(scene) ? scene : null
  if (scene.kind === 'attackers') return validAttackers(scene) ? scene : null
  if (scene.kind === 'distribution') return validDistribution(scene) ? scene : null
  if (
    scene.kind === 'zones' &&
    ((scene.side !== 'home' && scene.side !== 'away') ||
      !['attack', 'serve', 'weak'].includes(String(scene.show)) ||
      (scene.rosterEntryId !== null && typeof scene.rosterEntryId !== 'string'))
  )
    return null
  if (
    scene.kind === 'routes' &&
    ((scene.side !== null && scene.side !== 'home' && scene.side !== 'away') ||
      !['all', 'serve', 'spike', 'won'].includes(String(scene.show)) ||
      (scene.rosterEntryId !== null && typeof scene.rosterEntryId !== 'string'))
  )
    return null
  if (
    (scene.kind === 'leaders' || scene.kind === 'speeds') &&
    !isNumberOrNull(scene.setNumber ?? null)
  )
    return null
  if (
    scene.kind === 'player' &&
    (typeof scene.rosterEntryId !== 'string' ||
      (scene.balls !== undefined && !validBalls(scene.balls)))
  )
    return null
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
    automatic: cue.automatic === true,
    score: parseShownScore(cue.score),
    colors: {
      home: parseColor(cue.colors?.home, DEFAULT_COLORS.home),
      away: parseColor(cue.colors?.away, DEFAULT_COLORS.away),
    },
    layers: parseStageLayers(cue.layers),
    playback: parsePlayback(cue.playback),
    reel: parseReelRules(cue.reel),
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
    ? {
        sceneId: air.sceneId,
        scene,
        at: typeof air.at === 'number' ? air.at : 0,
        done: parseStageScene(air.done),
      }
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
  return now - current.at < REPLAY_OVER_MS[scene.kind]
    ? scene
    : { kind: cue.automatic ? 'auto' : 'live' }
}

/** Scenes that fill the screen with a picture; the others are played on the court. */
export function isPictureScene(scene: StageScene) {
  return scene.kind === 'live' || scene.kind === 'rally' || scene.kind === 'reel'
}

export function sameScene(left: StageScene, right: StageScene) {
  return JSON.stringify(left) === JSON.stringify(right)
}
