import { it, expect } from 'vitest'
import * as T from 'three'
import { solveLens, sensor, fromFilm, register } from './lens'
import { shot } from './graphics'

const aspect = 16 / 9
const source = new T.PerspectiveCamera(34, aspect, 0.1, 150)
source.position.set(9.6, 5, 27)
source.lookAt(9, 3.9, 4.5)
source.updateMatrixWorld()
const floor = [0, 6, 9, 12, 18, 18, 12, 9, 6, 0].map((x, i) => new T.Vector3(x, 0, i < 5 ? 0 : 9))
const marks = new Map(
  floor.map((at, i) => {
    const q = at.clone().project(source)
    return [i, { x: ((1 + q.x) * 65535) / 2, y: ((1 - q.y) * 65535) / 2 }]
  }),
)

it('recovers a sideline camera from the floor, including off-axis crops and points above the net', () => {
  const lens = solveLens(marks, aspect)!
  expect(lens.rms).toBeLessThan(0.0001)
  expect(lens.eye.distanceTo(source.position)).toBeLessThan(0.02)
  const target = new T.Vector3(11, 2, 3)
  const crop = { x: -505, top: -112, width: 2304, height: 1296 }
  const cam = new T.PerspectiveCamera(46, aspect, 0.1, 150)
  cam.position.set(15, 3, 7)
  cam.lookAt(target)
  fromFilm(cam, target, { lens, crop }, 1280, 720, 0)
  for (const p of [...floor, new T.Vector3(9, 2.43, 4.5), target]) {
    const filmed = p.clone().project(source),
      virtual = p.clone().project(cam)
    expect(640 * (virtual.x + 1)).toBeCloseTo(crop.x + (crop.width * (filmed.x + 1)) / 2, 1)
    expect(360 * (1 - virtual.y)).toBeCloseTo(crop.top + (crop.height * (1 - filmed.y)) / 2, 1)
    const pixel = sensor(lens, p)
    expect(register(lens, p, pixel.x - 0.5, -pixel.y).length()).toBeLessThan(0.001)
  }
})
it('does not invent a camera from one line or degenerate points', () => {
  expect(solveLens(new Map([...marks].slice(0, 5)), aspect)).toBeNull()
  expect(solveLens(new Map(floor.map((_, i) => [i, { x: 500, y: 1500 }])), aspect)).toBeNull()
})
it('completes the fade before turning, holds the angle on resume and returns to the film', () => {
  const edit = { trackId: 0, hitFrame: 60, flightEndFrame: 76, progress: 0.5 }
  expect(shot({ ...edit, impact: 0.28 }, 60)).toMatchObject({ blend: 1, orbit: 0 })
  expect(shot({ ...edit, impact: 1 }, 60)).toEqual(shot(edit, 60))
  expect(shot({ ...edit, progress: 0.72 }, 72).follow).toBe(1)
  expect(shot({ ...edit, progress: 0.9 }, 76)).toMatchObject({ orbit: 0, blend: 0, edge: 0 })
})
