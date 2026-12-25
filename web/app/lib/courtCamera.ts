/**
 * A small camera for the court on the big screen. Metres: x runs along the court from the home
 * side, y away from the viewer, z up; the middle of the court under the net is the origin.
 */
export interface CourtCamera {
  /** Degrees around the court; 0 looks across it, with home on the left. */
  turn: number
  /** Degrees above the floor. */
  height: number
  distance: number
  /** Where the middle of the court is on the 1920x1080 stage. */
  screenX: number
  screenY: number
  /** How bright the court is drawn. */
  light: number
  /** The place in the middle of the picture; the middle of the court without it. */
  look?: { x: number; y: number }
}
export interface Spot {
  x: number
  y: number
  z?: number
}
export interface Projected {
  x: number
  y: number
  /** Pixels per metre at this place. */
  scale: number
}

const FOCAL = 1_700
export const HALF_LENGTH = 9
export const HALF_WIDTH = 4.5
export const NET_TOP = 2.43
export const NET_BOTTOM = 1.43

/** Behind the figures of a player; the camera comes round the court to get there. */
export const PLAYER_CAMERA: CourtCamera = {
  turn: -24,
  height: 27,
  distance: 27.5,
  screenX: 1255,
  screenY: 640,
  light: 1,
}
export const PLAYER_CAMERA_FROM: CourtCamera = {
  ...PLAYER_CAMERA,
  turn: -68,
  height: 14,
  distance: 38,
  light: 0,
}

export function mixCameras(from: CourtCamera, to: CourtCamera, at: number): CourtCamera {
  const mix = (key: Exclude<keyof CourtCamera, 'look'>) => from[key] + (to[key] - from[key]) * at
  return {
    turn: mix('turn'),
    height: mix('height'),
    distance: mix('distance'),
    screenX: mix('screenX'),
    screenY: mix('screenY'),
    light: mix('light'),
  }
}

/** Null for a place behind the camera. */
export function projector(camera: CourtCamera) {
  const turn = (camera.turn * Math.PI) / 180
  const height = (camera.height * Math.PI) / 180
  const [sinTurn, cosTurn] = [Math.sin(turn), Math.cos(turn)]
  const [sinHeight, cosHeight] = [Math.sin(height), Math.cos(height)]
  const look = camera.look ?? { x: 0, y: 0 }
  return (spot: Spot): Projected | null => {
    const x = spot.x - look.x
    const y = spot.y - look.y
    const z = spot.z ?? 0
    const depth =
      camera.distance - x * sinTurn * cosHeight + y * cosTurn * cosHeight - z * sinHeight
    if (depth < 0.5) return null
    const right = x * cosTurn + y * sinTurn
    const up = -x * sinTurn * sinHeight + y * cosTurn * sinHeight + z * cosHeight
    const scale = FOCAL / depth
    return { x: camera.screenX + right * scale, y: camera.screenY - up * scale, scale }
  }
}

/** Analysis positions run from 0 to 1 over the court and may lie outside it. */
export function courtSpot(position: { x: number; y: number }): Spot {
  return { x: (position.x - 0.5) * HALF_LENGTH * 2, y: (0.5 - position.y) * HALF_WIDTH * 2 }
}
