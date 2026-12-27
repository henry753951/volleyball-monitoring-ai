import { it, expect } from 'vitest'
import * as T from 'three'
import { solveLens, sensor, fromFilm, register, orbitFrame, guardOrbit } from './lens'
import { releaseFrame, shot } from './graphics'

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

it('changes framing by equal ratios, holds an off-axis anchor and turns once on a long dolly', () => {
  const lens = solveLens(marks, aspect)!
  const target = new T.Vector3(3, 1.9, 2.2)
  const crop = { x: -390, top: -750, width: 3584, height: 2016 }
  const end = new T.PerspectiveCamera(34, aspect, 0.1, 150)
  end.position.set(-1, 2.4, 5.2)
  end.lookAt(target)
  end.updateMatrixWorld()
  const steps = 60
  const angle = lens.rotation.angleTo(end.quaternion)
  const start = target.clone().project(source)
  const x = (2 * crop.x + crop.width * (start.x + 1)) / 1280 - 1
  const y = 1 - (2 * crop.top + crop.height * (1 - start.y)) / 720
  const distance = (camera: T.PerspectiveCamera) =>
    -target.clone().applyMatrix4(camera.matrixWorldInverse).z
  const initialDepth = distance(source)
  const endDepth = distance(end)
  const startScale = (lens.focal * crop.width) / initialDepth
  const endScale = (360 * end.projectionMatrix.elements[5]!) / endDepth
  for (let i = 0; i <= steps; i++) {
    const camera = end.clone()
    const t = i / steps
    fromFilm(camera, target, { lens, crop }, 1280, 720, t)
    const depth = distance(camera)
    const scale = (360 * camera.projectionMatrix.elements[5]!) / depth
    const anchor = target.clone().project(camera)
    expect(anchor.x).toBeCloseTo((1 - t) * x, 5)
    expect(anchor.y).toBeCloseTo((1 - t) * y, 5)
    expect(camera.quaternion.angleTo(lens.rotation)).toBeCloseTo(t * angle, 5)
    expect(depth).toBeCloseTo(initialDepth * (endDepth / initialDepth) ** t, 4)
    expect(scale).toBeCloseTo(startScale * (endScale / startScale) ** t, 5)
    expect(anchor.unproject(camera).distanceTo(target)).toBeLessThan(1e-7)
    if (i === steps) expect(camera.position.distanceTo(end.position)).toBeLessThan(1e-8)
  }
})

it('does not flash on a rounded contact frame, and only crossfades when aligned to the film', () => {
  const edit = { trackId: 1, hitFrame: 60, flightEndFrame: 76, progress: 0.5 }
  const early = shot({ ...edit, progress: 0.4999 }, 60)
  expect(early).toMatchObject({ blend: 0, orbit: 0, follow: 0 })
  expect(early.approach).toBeCloseTo(shot({ ...edit, impact: 0 }, 60).approach, 8)
  for (let i = 0; i <= 100; i++) {
    const t = i / 100
    const enter = shot({ ...edit, impact: t }, 60)
    const exit = shot({ ...edit, progress: 0.5 + t * 0.3, frameTime: 60 + 16 * t }, 60)
    if (enter.orbit > 0) expect(enter.blend).toBe(1)
    if (exit.orbit > 0) expect(exit.blend).toBe(1)
    expect(exit.follow + exit.orbit).toBeCloseTo(1, 9)
  }
  expect(shot({ ...edit, progress: 1 }, 67)).toMatchObject({ blend: 0, orbit: 0, pullout: 1 })
})

it('eases both ends of the turn, with continuous movement between two video samples', () => {
  const edit = { trackId: 1, hitFrame: 60, flightEndFrame: 76, progress: 0.5 }
  const enter = (impact: number) => shot({ ...edit, impact }, 60).orbit
  const exit = (frameTime: number) =>
    shot({ ...edit, progress: 0.51, frameTime }, Math.round(frameTime)).orbit
  expect(enter(0.281)).toBeLessThan(1e-7)
  expect(1 - enter(0.999)).toBeLessThan(1e-7)
  const steps = Array.from({ length: 9 }, (_, i) => exit(65 + i / 8))
  for (let i = 1; i < steps.length; i++) {
    expect(steps[i]).toBeLessThan(steps[i - 1]!)
    expect(steps[i - 1]! - steps[i]!).toBeCloseTo((steps[0]! - steps[8]!) / 8, 8)
  }
})

it('carries the same film magnification through a returning orbit without a second pullback', () => {
  const lens = solveLens(marks, aspect)!
  const anchor = new T.Vector3(7, 1.6, 5)
  const direction = new T.Vector3(-0.81, 0.07, 0.59).normalize()
  const w = 1280,
    h = 720
  for (let i = 0; i <= 40; i++) {
    const follow = i / 40
    const crop = { x: -445 - follow * 190, top: -354, width: 2560, height: 1440 }
    const frame = orbitFrame({ lens, crop }, anchor, w, h, follow)
    const camera = new T.PerspectiveCamera(
      (2 * Math.atan(frame.span / 11.1) * 180) / Math.PI,
      aspect,
      0.05,
      400,
    )
    camera.position.copy(frame.focus).addScaledVector(direction, 5.55)
    camera.lookAt(frame.focus)
    fromFilm(camera, frame.focus, { lens, crop }, w, h, 1 - follow)
    const depth = -frame.focus.clone().applyMatrix4(camera.matrixWorldInverse).z
    const scale = (h * 0.5 * camera.projectionMatrix.elements[5]!) / depth
    const expected =
      (lens.focal * crop.width) /
      -anchor.clone().sub(lens.eye).applyQuaternion(lens.rotation.clone().invert()).z
    expect(scale).toBeCloseTo(expected, 6)
    if (i === 0) expect(frame.focus.distanceTo(anchor)).toBeLessThan(1e-8)
    if (i === 40) {
      const point = frame.focus.clone().project(camera)
      expect(point.x).toBeCloseTo(0, 7)
      expect(point.y).toBeCloseTo(0, 7)
      expect(camera.position.distanceTo(lens.eye)).toBeLessThan(1e-7)
    }
  }
})

it('keeps the hand and ball inside the orbit by panning only, and never offsets the film', () => {
  const camera = source.clone()
  camera.updateMatrixWorld()
  const ball = new T.Vector3(1.13, 0.1, 0.98).unproject(camera)
  const hand = new T.Vector3(0.98, 0.23, 0.98).unproject(camera)
  const foot = new T.Vector3(0.67, -0.72, 0.98).unproject(camera)
  const start = camera.projectionMatrix.clone()
  guardOrbit(camera, [hand, foot], ball, 0)
  expect(camera.projectionMatrix.equals(start)).toBe(true)
  guardOrbit(camera, [hand, foot], ball, 0.6)
  for (const p of [hand, foot, ball]) {
    const q = p.clone().project(camera)
    expect(Math.max(Math.abs(q.x), Math.abs(q.y))).toBeLessThan(0.94)
    expect(q.unproject(camera).distanceTo(p)).toBeLessThan(1e-6)
  }
  for (const index of [0, 5])
    expect(camera.projectionMatrix.elements[index]).toBe(start.elements[index])
})

it('stays virtual over a two-frame block, glides out only after the change of direction and never rewinds the contact', () => {
  const edit = {
    hitFrame: 572,
    trackId: 9,
    block: { frame: 574, trackId: 7, seconds: 574 / 60 },
    flightEndFrame: 612,
    flightPortion: 0.55,
    progress: 0.5,
  }
  const at = (t: number) =>
    shot({ ...edit, frameTime: t, progress: 0.5 + (0.5 * (t - 572)) / 72 }, Math.round(t))
  expect(releaseFrame(572.25, edit)).toBe(572)
  expect(releaseFrame(572.25, { ...edit, block: undefined })).toBe(572.25)
  expect(releaseFrame(572.99999, edit)).toBeCloseTo(572.99999, 7)
  expect(releaseFrame(573.25, edit)).toBe(573.25)
  expect(at(572)).toMatchObject({ orbit: 1, blend: 1, transfer: 0 })
  expect(at(573).transfer).toBeCloseTo(0.5)
  expect(at(574)).toMatchObject({ orbit: 1, blend: 1, transfer: 1, flight: 0 })
  expect(at(575).orbit).toBeLessThan(1)
  expect(at(575).orbit).toBeGreaterThan(0.95)
  expect(at(612)).toMatchObject({ orbit: 0, blend: 0, flight: 1 })
  expect(at(644)).toMatchObject({ orbit: 0, blend: 0, pullout: 1 })
  let prior = 572
  for (let i = 0; i <= 20; i++) {
    const v = releaseFrame(572.25 + (1.75 * i) / 20, edit)
    expect(v).toBeGreaterThanOrEqual(prior)
    expect(v - prior).toBeLessThan(0.17)
    prior = v
  }
  expect(prior).toBe(574)
})
