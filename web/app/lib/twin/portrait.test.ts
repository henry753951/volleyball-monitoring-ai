import { expect, it } from 'vitest'
import { portraitPose } from './portrait'
import type { MotionMedia, MotionPerson } from '~/utils/replay/motionLayers'

const contact = { runId: 'selected', frame: 0, trackId: 0 }
function media() {
  const actor: MotionPerson = {
    id: 0,
    sourceId: 9,
    box: [100, 100, 300, 300],
    ground: [5, 4, 0],
    xyz: [
      [5, 4, 1.7],
      [4.95, 4, 1.65],
      [5.05, 4, 1.65],
      [4.9, 4, 1.63],
      [5.1, 4, 1.63],
      [4.8, 4, 1.5],
      [5.2, 4, 1.5],
      [4.75, 4, 1.8],
      [5.25, 4, 1.2],
      [4.8, 4, 2.1],
      [5.3, 4, 0.9],
      [4.9, 4, 1],
      [5.1, 4, 1],
      [4.9, 4, 0.52],
      [5.1, 4, 0.52],
      [4.9, 4, 0.08],
      [5.1, 4, 0.08],
    ],
    uv: [],
    foot: null,
    height: null,
    airborne: false,
    action: '',
    body: '',
    detail: '',
    skill: '',
    prob: 1,
  }
  const data: MotionMedia = {
    version: 1,
    runId: 'selected',
    width: 1920,
    height: 1080,
    sha256: '',
    frames: [{ people: [actor], ball: [4.8, 4, 2.23], phase: null, group: null }],
  }
  return { data, actor }
}

it('requires the selected run, contact frame and assigned track, including track zero', () => {
  const { data, actor } = media()
  expect(portraitPose(data, contact)?.joints).toHaveLength(17)
  expect(portraitPose(data, { ...contact, runId: 'previous' })).toBeNull()
  expect(portraitPose(data, { ...contact, frame: 1 })).toBeNull()
  expect(portraitPose(data, { ...contact, trackId: actor.sourceId })).toBeNull()
  actor.id = null
  expect(portraitPose(data, contact)).toBeNull()
})
it('omits distant Mono samples and never synthesizes a missing skeleton', () => {
  const { data, actor } = media()
  expect(portraitPose(data, contact)?.ball?.y).toBeCloseTo(2.23)
  data.frames[0]!.ball = [9, 7, 3]
  expect(portraitPose(data, contact)?.ball).toBeNull()
  actor.xyz = null
  expect(portraitPose(data, contact)).toBeNull()
})
