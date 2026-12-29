/** The people on court at one time. */
import * as T from 'three'
import { createActor, type Actor } from './actor'
import type { Studio } from './cast'
import { pictureSize, quality } from '../quality'
import type { Crew } from '../players'

export function troupe(studio: Studio, close: boolean): Crew {
  const group = new T.Group()
  const actors: Actor[] = []
  let count = 0
  return {
    group,
    put(role) {
      const { position, joints, ground } = role
      const look = studio.look(role, pictureSize(close))
      if (!look) return null
      let actor = actors[count++]
      if (!actor) {
        actor = createActor(studio.bones)
        actors.push(actor)
        group.add(actor.group)
      }
      actor.wear(look, close ? 0 : quality().shape)
      actor.group.visible = true
      actor.group.position.copy(position)
      actor.pose(joints, ground)
      return actor.meshes
    },
    end() {
      for (let i = count; i < actors.length; i++) actors[i]!.group.visible = false
      count = 0
    },
  }
}
