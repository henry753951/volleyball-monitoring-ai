import * as T from 'three'
import { createAthlete } from './rig'
import { print } from './figure'
import type { MotionFigureInput } from '../../utils/motionFigure'

/** One reusable surface for programme, preview and replay. Only the composited
 * image lives in the player. In particular we don't create a WebGL context per clip. */
function studio() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return null
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 40)
  const mask = document.createElement('canvas')
  const ink = mask.getContext('2d')!
  const actor = createAthlete('#07ae81')
  let jersey = ''
  scene.add(actor.group)
  return (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scale: number,
    baseline: number,
    pitch: number,
    input: MotionFigureInput,
  ) => {
    if (context.isContextLost()) return false
    const ratio = Math.min(1, 1440 / w, 900 / h)
    const width = Math.round(w * ratio),
      height = Math.round(h * ratio)
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false)
    const theta = (input.angle * Math.PI) / 180
    const r = 12 * Math.cos(pitch)
    camera.position.set(Math.sin(theta) * r, 12 * Math.sin(pitch), Math.cos(theta) * r)
    camera.lookAt(0, 0, 0)
    camera.left = -w / (2 * scale)
    camera.right = -camera.left
    camera.top = baseline / scale
    camera.bottom = (baseline - h) / scale
    camera.updateProjectionMatrix()
    const next = input.jersey?.match(/^\d{1,2}$/)?.[0] ?? ''
    if (next !== jersey) {
      jersey = next
      const material = actor.mesh.material
      material.map?.dispose()
      material.map = jersey ? print(Number(jersey)) : null
      material.needsUpdate = true
    }
    actor.kit(input.color)
    actor.pose(input.joints, input.ground)
    renderer.render(scene, camera)
    if (input.impact != null) {
      if (mask.width !== width || mask.height !== height) {
        mask.width = width
        mask.height = height
      }
      ink.globalCompositeOperation = 'copy'
      ink.drawImage(canvas, 0, 0)
      ink.globalCompositeOperation = 'source-in'
      const distance = h * (0.04 + 0.04 * Math.sin(input.impact * Math.PI))
      for (const [offset, tint] of [
        [2.45, '#12617b'],
        [1.18, '#00bfad'],
        [0.22, '#e0ff73'],
      ] as const) {
        ink.fillStyle = tint
        ink.fillRect(0, 0, width, height)
        ctx.drawImage(mask, -distance * offset, distance * offset * 0.26, w, h)
      }
    }
    ctx.drawImage(canvas, 0, 0, w, h)
    return true
  }
}
let shared: ReturnType<typeof studio> | undefined
export function paintMesh(...args: Parameters<NonNullable<ReturnType<typeof studio>>>) {
  try {
    if (shared === undefined) shared = studio()
    return shared?.(...args) ?? false
  } catch {
    shared = null
    return false
  }
}
