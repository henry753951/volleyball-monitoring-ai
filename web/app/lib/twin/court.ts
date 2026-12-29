import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createArena } from './arena'
import { createBeams } from './beams'
import { createRipples, hallMoment } from './show'
import { createSigns, DUSK, type Kits } from './signs'
import { createMirror } from './mirror'
import type { Quality } from './quality'
import { HALF_LENGTH as X, HALF_WIDTH as Z, NET_BOTTOM, NET_TOP } from '../court/courtCamera'

const FREE = '#2a6a80'
const FIELD = '#d4693a'
const FLOOR_WIDTH = 32
const FLOOR_DEPTH = 23
const POST = 0.8
const EDGE = 0.35

/** The floor painted once in court metres: sports vinyl in two colours. */
function markings() {
  const canvas = document.createElement('canvas')
  const pixels = 80
  canvas.width = FLOOR_WIDTH * pixels
  canvas.height = FLOOR_DEPTH * pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(pixels, pixels)
  ctx.translate(FLOOR_WIDTH / 2 - X, FLOOR_DEPTH / 2 - Z)
  ctx.fillStyle = FREE
  ctx.fillRect(-7, -7, FLOOR_WIDTH, FLOOR_DEPTH)
  ctx.fillStyle = FIELD
  ctx.fillRect(0, 0, 18, 9)

  ctx.fillStyle = '#e9e7e0'
  for (const z of [0, 8.95]) ctx.fillRect(0, z, 18, 0.05)
  for (const x of [0, 6, 8.975, 11.95, 17.95]) ctx.fillRect(x, 0, 0.05, 9)
  for (const sign of [-1, 1]) {
    for (const z of [0, 8.95]) ctx.fillRect(X + sign * 9.2, z, sign * 0.15, 0.05)
    for (const x of [6, 11.95])
      for (let i = 0; i < 5; i++)
        ctx.fillRect(x, Z + sign * (Z + 0.2 + 0.35 * i), 0.05, sign * 0.15)
  }
  ctx.font = 'italic 900 1.15px Archivo, Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#e9e7e0b0'
  for (const [z, turn] of [
    [-3, Math.PI],
    [12, 0],
  ] as const) {
    ctx.save()
    ctx.translate(X, z)
    ctx.rotate(turn)
    ctx.fillText('VOLLEYBALL', 0, 0)
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 16
  return map
}

function floor(glass: ReturnType<typeof createMirror>) {
  const map = markings()
  const finish = new T.MeshStandardMaterial({
    map,
    color: map ? '#ffffff' : FIELD,
    roughness: 0.9,
  })
  finish.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, glass.uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 onFloor;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nonFloor=(modelMatrix*vec4(transformed,1.)).xyz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 onFloor;
        uniform sampler2D glass;uniform mat4 glassView;uniform float glassOn;
        float speck(vec2 p){return fract(sin(dot(floor(p),vec2(12.99,78.23)))*43758.55);}
        float cloud(vec2 p){vec2 f=fract(p);f=f*f*(3.-2.*f);return mix(mix(speck(p),speck(p+vec2(1.,0.)),f.x),mix(speck(p+vec2(0.,1.)),speck(p+1.),f.x),f.y);}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Rolls of vinyl, a metre and a half wide, with a little wear.
        float wear=cloud(onFloor.xz*.7)*.6+cloud(onFloor.xz*2.9)*.4;
        float near=1.-smoothstep(6.,16.,length(vViewPosition));
        float seam=1.-smoothstep(.003,.012,abs(fract(onFloor.z/1.5)-.5)*1.5);
        diffuseColor.rgb*=.93+.12*wear+.05*near*(speck(onFloor.xz*240.)-.5)-.07*seam*near;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 eye=normalize(cameraPosition-onFloor);
        float flat_=pow(1.-clamp(eye.y,0.,1.),2.6);
        // The rows of lamps, drawn out by the varnish.
        vec2 roof=onFloor.xz-eye.xz/max(.08,eye.y)*12.4;
        float row=abs(abs(roof.y-4.5)-7.4);
        outgoingLight+=vec3(1.,.95,.86)*(.012+.1*flat_)*(1.-smoothstep(.2,4.,row))*(1.-smoothstep(11.,16.,abs(roof.x-9.)));
        if(glassOn>.5){
          vec4 at=glassView*vec4(onFloor,1.);vec2 uv=at.xy/at.w;vec3 seen=vec3(0.);float sum=0.;
          for(int i=-3;i<=3;i++){float k=exp(-float(i*i)*.12);seen+=k*texture2D(glass,uv+vec2((wear-.5)*.004,float(i)*.0075)).rgb;sum+=k;}
          outgoingLight=mix(outgoingLight,seen/sum,(.015+.2*flat_)*(.7+.6*wear));
        }
        #include <opaque_fragment>`,
      )
  }
  const surface = new T.Mesh(new T.PlaneGeometry(FLOOR_WIDTH, FLOOR_DEPTH), finish)
  surface.name = 'floor'
  surface.rotation.x = -Math.PI / 2
  surface.position.set(X, 0, Z)
  surface.receiveShadow = true
  return surface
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
  cylinder(z, 0, 0.055, 0.2, '#16263f')
  cylinder(z, 0.055, 1.92, 0.145, '#1f4680')
  for (const y of [0.14, 1.78, 1.88]) cylinder(z, y, 0.032, 0.147, '#e4e6e8')
  cylinder(z, 1.975, 0.04, 0.15, '#1a3a68')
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
  net.castShadow = true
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

/** `hall` puts the arena around the court; a small tactical picture is clearer without. */
export function createCourt(hall = true) {
  const group = new T.Group()
  const { net, tape } = volleyballNet()
  const posts = [post(-POST), post(9 + POST)]
  const glass = createMirror()
  const ground = new T.Group()
  const surround = new T.Mesh(
    new T.PlaneGeometry(160, 160),
    new T.MeshBasicMaterial({ color: DUSK, depthWrite: false, toneMapped: false }),
  )
  surround.rotation.x = -Math.PI / 2
  surround.position.y = -0.02
  surround.renderOrder = -1
  ground.add(surround, floor(glass))
  const signs = createSigns()
  const arena = hall ? createArena() : null
  const beams = createBeams()
  group.add(ground, net, tape, ...posts)
  const ripples = createRipples()
  if (arena) group.add(arena.group, signs.group, beams.group, ripples.mesh)
  /** Before the picture itself: what the floor mirrors. */
  function reflect(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    glass.draw(renderer, scene, camera, arena ? [ground, arena.lamps, beams.group] : [ground])
  }
  function set({ mirror }: Quality) {
    beams.group.visible = mirror
    glass.uniforms.glassOn.value = mirror && hall ? 1 : 0
  }
  function update(focusX: number, focusY: number, camera: T.PerspectiveCamera) {
    const eye = camera.position
    signs.update(camera)
    arena?.update(eye)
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
  /** `frame`: the picture that is shown. */
  const write = (kits: Kits | undefined, frame: number) => {
    if (!arena) return
    if (signs.write(kits)) {
      arena.write(kits)
      beams.write(kits)
    }
    const moment = kits?.show ? hallMoment(kits.show, frame) : null
    const inks = kits ?? { left: '#ffffff', right: '#ffffff' }
    signs.shine(moment?.point ?? null)
    arena.light(moment, inks)
    beams.take(moment?.point ?? null)
    ripples.update(moment?.ripples ?? [], inks)
  }
  return { group, update, reflect, set, write }
}
