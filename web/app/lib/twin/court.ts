import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HALF_LENGTH as X, HALF_WIDTH as Z, NET_BOTTOM, NET_TOP } from '../court/courtCamera'

const APRON = '#0b202c'
const FLOOR_WIDTH = 32
const FLOOR_DEPTH = 20
const POST = 0.8
const EDGE = 0.35

/** A single mipmapped floor, painted once in court metres. Its top edge is the far sideline. */
function parquet() {
  const canvas = document.createElement('canvas')
  const pixels = 80
  canvas.width = FLOOR_WIDTH * pixels
  canvas.height = FLOOR_DEPTH * pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(pixels, pixels)
  ctx.translate(FLOOR_WIDTH / 2 - X, FLOOR_DEPTH / 2 - Z)
  ctx.fillStyle = APRON
  ctx.fillRect(-7, -5.5, FLOOR_WIDTH, FLOOR_DEPTH)

  const teal = ctx.createLinearGradient(0, -3.5, 0, 12.5)
  teal.addColorStop(0, '#0d6170')
  teal.addColorStop(0.46, '#139090')
  teal.addColorStop(1, '#0d6878')
  ctx.fillStyle = teal
  ctx.fillRect(-5, -3.5, 28, 16)
  ctx.lineWidth = 0.022
  ctx.strokeStyle = '#95e7df55'
  ctx.strokeRect(-4.8, -3.3, 27.6, 15.6)

  // Stagger the joins. Neighbouring boards have different grain, even in the grazing view.
  let seed = 1342
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, 18, 9)
  ctx.clip()
  ctx.fillStyle = '#d48440'
  ctx.fillRect(0, 0, 18, 9)
  for (let row = 0; row < 54; row++) {
    const z = row / 6
    for (let x = -random() * 2; x < 18;) {
      const length = 1.6 + random() * 1.7
      ctx.fillStyle = `hsl(${24 + random() * 4} 78% ${57 + random() * 7}%)`
      ctx.fillRect(x, z, length + 0.002, 1 / 6 + 0.002)
      ctx.fillStyle = '#77351935'
      ctx.fillRect(x, z, length, 0.008)
      ctx.fillRect(x, z, 0.008, 1 / 6)
      for (let i = 0; i < 6; i++) {
        const start = x + length * 0.3 * random()
        const y = z + 0.015 + random() * 0.13
        ctx.lineWidth = 0.004 + 0.01 * random()
        ctx.strokeStyle = i % 2 ? '#ffc57869' : '#8d42141c'
        ctx.beginPath()
        ctx.moveTo(start, y)
        ctx.quadraticCurveTo(x + length * 0.55, y + (random() - 0.5) * 0.045, x + length, y)
        ctx.stroke()
      }
      x += length
    }
  }
  ctx.fillStyle = '#ffdd8738'
  ctx.fillRect(6, 0, 6, 9)
  ctx.restore()

  ctx.fillStyle = '#fffdf1'
  for (const z of [0, 8.95]) ctx.fillRect(0, z, 18, 0.05)
  for (const x of [0, 6, 8.975, 11.95, 17.95]) ctx.fillRect(x, 0, 0.05, 9)
  for (const sign of [-1, 1]) {
    for (const z of [0, 8.95]) ctx.fillRect(X + sign * 9.2, z, sign * 0.15, 0.05)
    for (const x of [6, 11.95])
      for (let i = 0; i < 5; i++)
        ctx.fillRect(x, Z + sign * (Z + 0.2 + 0.35 * i), 0.05, sign * 0.15)
  }

  // Soft pools of overhead light, and the narrow shadow of the net on the varnish.
  function pool(x: number, z: number, width: number, depth: number, color: string) {
    if (!ctx) return
    ctx.save()
    ctx.translate(x, z)
    ctx.scale(width, depth)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    glow.addColorStop(0, color)
    glow.addColorStop(1, color.slice(0, 7) + '00')
    ctx.fillStyle = glow
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  for (const x of [3.4, 14.6]) {
    pool(x, 4.5, 7.7, 8.2, '#fff1be28')
    pool(x, 2.2, 5.7, 0.72, '#fffae520')
  }
  pool(X - 0.13, Z, 0.23, 6.2, '#4d24172c')
  for (const z of [-POST, 9 + POST]) pool(X - 0.06, z, 0.61, 0.37, '#001022a6')
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

function floor() {
  const map = parquet()
  const finish = new T.MeshBasicMaterial({ map, color: map ? '#ffffff' : '#e79651' })
  // Reflect soft overhead strips in the polished wood. The reflection moves with the camera.
  if (map)
    finish.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec2 point = vec2(vMapUv.x * 32.0 - 7.0, 14.5 - vMapUv.y * 20.0);
      vec2 ceiling = point + (point - cameraPosition.xz) * (7.0 / max(0.5, cameraPosition.y));
      float footprint = (1.0 - smoothstep(8.0, 14.0, abs(ceiling.x - 9.0)))
                      * (1.0 - smoothstep(8.0, 12.0, abs(ceiling.y - 4.5)));
      footprint *= (1.0 - smoothstep(9.0, 12.0, abs(point.x - 9.0)))
                 * (1.0 - smoothstep(4.5, 6.5, abs(point.y - 4.5)));
      float strip = abs(fract((ceiling.y - 4.5) / 7.0 + 0.5) - 0.5);
      float sheen = 0.055 * (1.0 - smoothstep(0.0, 0.32, strip))
                  + 0.033 * (1.0 - smoothstep(0.03, 0.09, strip));
      outgoingLight += vec3(1.0, 0.93, 0.81) * footprint * sheen;
      #include <opaque_fragment>
    `,
      )
    }
  const surface = new T.Mesh(new T.PlaneGeometry(FLOOR_WIDTH, FLOOR_DEPTH), finish)
  surface.name = 'parquet'
  surface.rotation.x = -Math.PI / 2
  surface.position.set(X, 0, Z)
  return surface
}

/** The horizon surrounds the camera even when the director goes behind the player. */
function horizon() {
  const dome = new T.SphereGeometry(1, 32, 64)
  const position = dome.getAttribute('position')
  const colors = []
  const low = new T.Color(APRON)
  const high = new T.Color('#040b18')
  const haze = new T.Color('#264456')
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    const color = low.clone().lerp(high, T.MathUtils.smoothstep(y, 0.02, 0.32))
    color.lerp(haze, 0.72 * Math.exp(-(((y - 0.05) / 0.075) ** 2)))
    colors.push(color.r, color.g, color.b)
  }
  dome.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const sky = new T.Mesh(
    dome,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.BackSide,
      depthWrite: false,
    }),
  )
  sky.renderOrder = -2
  return sky
}

const lift = (z: number) => 0.018 * ((z - Z) / (Z + EDGE)) ** 2

/** Fixed lighting on the hardware keeps it independent of the lights used for the athlete. */
function fittings() {
  const parts: T.BufferGeometry[] = []
  function add(shape: T.BufferGeometry, color: string, y: number, z: number, curved = false) {
    shape.translate(X, y, z)
    const positions = shape.getAttribute('position')
    const normals = shape.getAttribute('normal')
    const pigment = new T.Color(color)
    const colors = []
    for (let i = 0; i < positions.count; i++) {
      if (curved) positions.setY(i, positions.getY(i) + lift(positions.getZ(i)))
      const light = 0.77 + normals.getX(i) * 0.13 + normals.getY(i) * 0.2 - normals.getZ(i) * 0.19
      colors.push(pigment.r * light, pigment.g * light, pigment.b * light)
    }
    shape.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    parts.push(shape)
  }
  function cylinder(z: number, bottom: number, height: number, radius: number, color: string) {
    add(new T.CylinderGeometry(radius, radius, height, 16), color, bottom + height / 2, z)
  }
  function mesh(name: string) {
    const item = new T.Mesh(
      mergeGeometries(parts),
      new T.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    )
    item.name = name
    return item
  }
  return { add, cylinder, mesh }
}

function post(z: number) {
  const { cylinder, mesh } = fittings()
  cylinder(z, 0, 0.055, 0.2, '#0b253d')
  cylinder(z, 0.055, 1.92, 0.145, '#126084')
  for (const y of [0.14, 1.78, 1.88]) cylinder(z, y, 0.032, 0.147, '#55d5d5')
  cylinder(z, 1.975, 0.04, 0.15, '#0e3554')
  cylinder(z, 2.015, 0.54, 0.051, '#c8d5db')
  cylinder(z, 2.52, 0.05, 0.058, '#092437')
  return mesh(z < 0 ? 'far-post' : 'near-post')
}

function volleyballNet() {
  const { add, cylinder, mesh } = fittings()
  const lines: number[] = []
  const span = 9 + EDGE * 2
  function cord(z: number, y: number, endZ: number, endY: number) {
    lines.push(X, y + lift(z), z, X, endY + lift(endZ), endZ)
  }
  for (let i = 0; i <= 97; i++) {
    const z = -EDGE + i / 10
    cord(z, NET_BOTTOM, z, NET_TOP)
    if (i < 97)
      for (let row = 1; row < 10; row++) {
        const y = NET_BOTTOM + row / 10
        cord(z, y, z + 0.1, y)
      }
  }
  const threads = new T.BufferGeometry()
  threads.setAttribute('position', new T.Float32BufferAttribute(lines, 3))
  const net = new T.LineSegments(
    threads,
    new T.LineBasicMaterial({
      color: '#081b27',
      transparent: true,
      depthWrite: false,
    }),
  )
  net.name = 'mesh'
  add(new T.BoxGeometry(0.028, 0.07, span, 1, 1, 40), '#ffffff', NET_TOP - 0.035, Z, true)
  add(new T.BoxGeometry(0.021, 0.05, span, 1, 1, 40), '#f6faf9', NET_BOTTOM + 0.025, Z, true)
  for (const sign of [-1, 1]) {
    const z = Z + sign * Z
    add(new T.BoxGeometry(0.031, 1, 0.05), '#f9ffff', NET_BOTTOM + 0.52, z)
    for (const y of [NET_TOP - 0.02, NET_BOTTOM + 0.04])
      add(
        new T.BoxGeometry(0.014, 0.014, POST - EDGE),
        '#162b3a',
        y,
        z + (sign * (POST + EDGE)) / 2,
      )
    for (let i = 0; i < 8; i++)
      cylinder(z, NET_TOP + lift(z) + i / 10, 0.1, 0.012, i % 2 ? '#f83b43' : '#ffffff')
  }
  return { net, tape: mesh('tape') }
}

export function createCourt() {
  const group = new T.Group()
  const sky = horizon()
  const { net, tape } = volleyballNet()
  const posts = [post(-POST), post(9 + POST)]
  const surround = new T.Mesh(
    new T.PlaneGeometry(160, 160),
    new T.MeshBasicMaterial({
      color: APRON,
      depthWrite: false,
    }),
  )
  surround.rotation.x = -Math.PI / 2
  surround.renderOrder = -1
  group.add(sky, surround, floor(), net, tape, ...posts)
  function update(focusX: number, focusY: number, camera: T.PerspectiveCamera) {
    const eye = camera.position
    sky.position.copy(eye)
    sky.scale.setScalar(camera.far * 0.9)
    const dx = focusX - eye.x,
      dz = focusY - eye.z
    const length = Math.hypot(dx, dz)
    const close = 1 - T.MathUtils.smoothstep(length, 11, 15)
    // Closest horizontal distance between the viewing ray and each obstacle. The mesh and
    // individual pads fade independently, leaving the far post to anchor the perspective.
    const distance = (z: number) => {
      const t = T.MathUtils.clamp(
        ((X - eye.x) * dx + (z - eye.z) * dz) / Math.max(0.001, length * length),
        0,
        1,
      )
      return Math.hypot(
        eye.x + t * dx - X,
        eye.z + t * dz - z,
        Math.max(0, eye.y * (1 - t) - NET_TOP),
      )
    }
    const t = Math.abs(dx) < 1e-6 ? 1 : T.MathUtils.clamp((X - eye.x) / dx, 0, 1)
    const z = T.MathUtils.clamp(eye.z + t * dz, -EDGE, 9 + EDGE)
    const crossing = Math.min(distance(z), distance(-EDGE), distance(9 + EDGE))
    const visibility = 1 - close * (1 - T.MathUtils.smoothstep(crossing, 0.06, 0.72))
    net.material.opacity = 0.045 + visibility * 0.43
    tape.material.opacity = 0.11 + visibility * 0.89
    posts.forEach((item, index) => {
      item.material.opacity =
        1 -
        close * 0.92 * (1 - T.MathUtils.smoothstep(distance(index ? 9 + POST : -POST), 0.15, 0.78))
    })
  }
  return { group, update }
}
