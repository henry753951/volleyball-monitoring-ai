import * as T from 'three'
import { register, type Take } from './lens'

// Alternating curved panels, following the court design in volley-sim2real.
function panels() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffcf26'
  ctx.fillRect(0, 0, 512, 256)
  for (let i = -1; i <= 6; i++) {
    ctx.fillStyle = i % 3 === 1 ? '#fff7dd' : '#084794'
    const x = (i * 512) / 6
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.bezierCurveTo(x - 92, 82, x + 108, 145, x, 256)
    ctx.bezierCurveTo(x + 176, 146, x - 8, 102, x, 0)
    ctx.fill()
  }
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.wrapS = T.RepeatWrapping
  return texture
}

const up = new T.Vector3(0, 1, 0)
const world = (p: number[]) => new T.Vector3(p[0], p[2], p[1])
export function matchBall() {
  const mesh = new T.Mesh(
    new T.SphereGeometry(0.105, 32, 22),
    new T.MeshStandardMaterial({ map: panels(), roughness: 0.57 }),
  )
  const group = new T.Group()
  group.add(mesh)
  const segment = new T.CylinderGeometry(1, 0.88, 1, 10)
  const tail = Array.from({ length: 12 }, () => {
    const line = new T.Mesh(
      segment,
      new T.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    )
    group.add(line)
    return line
  })
  function draw(
    ball: number[] | null,
    path: number[][],
    frame: number,
    registration: number,
    color = '',
    take?: Take,
  ) {
    group.visible = !!ball
    if (!ball) return
    mesh.position.copy(world(ball))
    // At the dissolve, meet the filmed ball along its viewing ray. Leave
    // the Mono depth intact and release registration before the orbit ends.
    if (take?.imageBall && registration > 0) {
      const { lens, crop, imageBall } = take
      mesh.position.addScaledVector(
        register(
          lens,
          mesh.position,
          imageBall.x - 0.5,
          ((0.5 - imageBall.y) * crop.height) / crop.width,
        ),
        registration,
      )
    }
    mesh.rotation.set(0.44, frame * 0.26, frame * 0.12)
    for (let i = 0; i < tail.length; i++) {
      const line = tail[i]!
      const index = path.length - 1 - i
      line.visible = index > 0 && registration < 0.98
      if (!line.visible) continue
      const from = world(path[index - 1]!),
        to = i === 0 ? mesh.position : world(path[index]!)
      const v = to.clone().sub(from)
      const length = v.length()
      if (length < 0.001 || length > 1.8) {
        line.visible = false
        continue
      }
      const strength = 1 - i / Math.min(path.length, tail.length)
      const radius = 0.048 * strength
      line.position.copy(from).lerp(to, 0.5)
      line.scale.set(radius, length + 0.006, radius)
      line.quaternion.setFromUnitVectors(up, v.normalize())
      if (color) line.material.color.set(color)
      line.material.opacity = 0.76 * strength * (1 - registration)
    }
  }
  return { group, mesh, draw }
}
