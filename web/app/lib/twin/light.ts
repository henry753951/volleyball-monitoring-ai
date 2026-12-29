/** The lamps of the hall, as everybody on the court gets them. One of them throws shadows. */
import * as T from 'three'
import type { Quality } from './quality'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'

export function hallLight() {
  const group = new T.Group()
  const middle = new T.Object3D()
  middle.position.set(HALF_LENGTH, 0, HALF_WIDTH)
  const lamp = (x: number, y: number, z: number, strength: number, color: string) => {
    const light = new T.DirectionalLight(color, strength)
    light.position.set(HALF_LENGTH + x, y, HALF_WIDTH + z)
    light.target = middle
    group.add(light)
    return light
  }
  const key = lamp(-4.5, 14, 6.5, 2.7, '#fff3e4')
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.radius = 6
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.02
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 10, bottom: -10, near: 4, far: 28 })
  lamp(7, 12, -8, 0.7, '#e8efff')
  lamp(8, 12, 8, 0.6, '#fff8ee')
  // What the bright floor throws back.
  group.add(middle, new T.HemisphereLight('#e4eaf4', '#b98468', 1.5))
  function set({ shadow }: Quality) {
    key.castShadow = shadow > 0
    if (!shadow || key.shadow.mapSize.x === shadow) return
    key.shadow.mapSize.set(shadow, shadow)
    key.shadow.map?.dispose()
    key.shadow.map = null
  }
  return { group, set }
}
