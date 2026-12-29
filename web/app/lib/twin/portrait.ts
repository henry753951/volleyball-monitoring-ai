import * as T from 'three'
import { createAthlete } from './rig'
import { print } from './figure'
import { alignedPose, type Contact } from './refine'
import { volleyball } from '~/utils/replay/motionFigure'
import type { MotionMedia } from '~/utils/replay/motionLayers'

export interface PortraitContact extends Contact {
  trackId: number
  runId: string
}

function valid(point: number[] | null) {
  return point && point.length >= 3 && point.slice(0, 3).every(Number.isFinite)
}

/** A player card has no playback clock. Use exactly the identified contact from this run. */
export function portraitPose(media: MotionMedia, contact: PortraitContact) {
  if (media.version !== 1 || media.runId !== contact.runId || !Array.isArray(media.frames))
    return null
  const frame = media.frames[contact.frame]
  const raw = frame?.people.find(p => p.id === contact.trackId)
  if (!raw?.xyz || raw.xyz.length < 17 || !raw.xyz.every(valid) || !valid(raw.ground)) return null
  const pose = alignedPose(media.frames, contact.frame, raw, contact, media.width, media.height)
  if (!pose.xyz || !pose.ground || !pose.xyz.every(valid) || !valid(pose.ground)) return null
  const center = new T.Vector3(pose.ground[0], 0, pose.ground[1])
  const local = (p: number[]) => new T.Vector3(p[0], p[2], p[1]).sub(center)
  const joints = pose.xyz.map(local)
  const ball = frame?.ball && valid(frame.ball) ? local(frame.ball) : null
  // A distant Mono sample is unhelpful in a tight portrait. Never move it onto the player's hand.
  const showBall =
    ball && Math.min(joints[9]!.distanceTo(ball), joints[10]!.distanceTo(ball)) < 0.55
  return { pose, joints, ball: showBall ? ball : null }
}

/** Bake a single, transparent cutout. No render loop or live WebGL context remains on a board. */
export function paintPortrait(
  canvas: HTMLCanvasElement,
  media: MotionMedia,
  contact: PortraitContact,
  color: string,
  jersey: string,
) {
  const hero = portraitPose(media, contact)
  const ctx = canvas.getContext('2d')
  if (!hero || !ctx || !/^#[0-9a-f]{6}$/i.test(color)) return false
  const { pose, joints, ball } = hero
  const target = document.createElement('canvas')
  const context = target.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return false
  const renderer = new T.WebGLRenderer({ canvas: target, context, alpha: true, antialias: true })
  const actor = createAthlete('#07ae81')
  try {
    const w = canvas.width,
      h = canvas.height
    renderer.setSize(w, h, false)
    const scene = new T.Scene()
    scene.add(actor.group)
    actor.kit(color)
    if (/^[1-9]\d?$/.test(jersey)) actor.mesh.material.map = print(Number(jersey))
    actor.pose(pose.xyz!, pose.ground!)
    // Turn a little towards the near shoulder to keep the reaching arm clear of the torso.
    const shoulders = joints[5]!.clone().sub(joints[6]!)
    const yaw =
      Math.atan2(-shoulders.z, shoulders.x) + (joints[9]!.y > joints[10]!.y ? 0.42 : -0.42)
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 24)
    camera.position.set(8 * Math.sin(yaw), 0.54, 8 * Math.cos(yaw))
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const view = (p: T.Vector3) => p.clone().applyMatrix4(camera.matrixWorldInverse)
    const bounds = new T.Box3().setFromPoints(joints.map(view))
    if (ball) bounds.expandByPoint(view(ball))
    const size = bounds.getSize(new T.Vector3())
    const center = bounds.getCenter(new T.Vector3())
    const scale = Math.min(w / (size.x + 0.65), h / (size.y + 0.65))
    camera.left = center.x - w / (2 * scale)
    camera.right = center.x + w / (2 * scale)
    camera.top = center.y + h / (2 * scale)
    camera.bottom = center.y - h / (2 * scale)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    if (context.isContextLost()) return false
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(target, 0, 0)
    if (ball) {
      const p = ball.project(camera)
      volleyball(ctx, [((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2, 0], scale * 0.105)
    }
    return true
  } finally {
    actor.mesh.material.map?.dispose()
    actor.mesh.material.dispose()
    actor.mesh.geometry.dispose()
    actor.mesh.skeleton.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
