/** The players of one picture: real people as soon as they are dressed, else the figures of old. */
import type * as T from 'three'
import { Group } from 'three'
import { callPeople, people, type Player } from './people/cast'
import { troupe } from './people/troupe'
import { puppets } from './puppets'
import { pictureSize } from './quality'

export interface Role extends Player {
  /** Where the middle between the feet stands in the hall. */
  position: T.Vector3
  joints: number[][]
  ground: number[]
}
export interface Crew {
  group: T.Group
  /** The meshes of this player, or null while there are no clothes yet. */
  put(role: Role): readonly T.SkinnedMesh[] | null
  /** After the last player of a picture. */
  end(): void
}

/** Nobody waits longer than this for a hall with people in it. */
const LONGEST_WAIT_MS = 4_000

/** Asks for clothes ahead of time, so that they are ready when the camera arrives. True when they are. */
export function dressFor(player: Player, close = false) {
  void callPeople()
  const studio = people()
  return studio === null || !!studio?.look(player, pictureSize(close))
}

/** `close` is for the one player whom the camera goes up to: finer, and never waited for. */
export function createPlayers(close = false) {
  const group = new Group()
  const crews: { people?: Crew; puppets?: Crew } = {}
  let crew: Crew | undefined
  let scene: unknown
  let asked = 0
  let shown = false
  let missing = 0
  void callPeople()

  const patient = () =>
    !close && performance.now() - (asked ||= performance.now()) < LONGEST_WAIT_MS
  /** A crew plays a rally to its end, so that nobody changes shape in the middle of it. */
  function choose() {
    const studio = people()
    if (studio === undefined && patient()) return undefined
    const next = studio ? (crews.people ??= troupe(studio, close)) : (crews.puppets ??= puppets())
    if (next !== crew) {
      group.clear()
      group.add(next.group)
      shown = false
    }
    return next
  }
  return {
    group,
    /** The players are not there yet: nothing should be drawn. */
    waiting: false,
    /** `next` is anything that stays the same for as long as a rally goes on. */
    start(next: unknown) {
      if (next !== scene || !crew) crew = choose()
      scene = next
      missing = 0
      return !(this.waiting = !crew)
    },
    put(role: Role) {
      const meshes = crew?.put(role) ?? null
      if (!meshes) missing++
      return meshes
    },
    end() {
      crew?.end()
      this.waiting = !shown && missing > 0 && patient()
      if (!missing) shown = true
    },
  }
}
