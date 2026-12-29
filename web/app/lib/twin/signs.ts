/** The names of the two teams as tall letters on the wall before the stands, and a figure or two.
 *
 * Every team stands behind its own half. Whatever is between the camera and the court is left out. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'
import { LONG, WIDE } from './arena'
import type { HallMoment, HallShow } from './show'

export interface HallSign {
  name: string
  /** The points before this rally, as on the scoreboard. */
  points: number
}
export interface Kits {
  left: string
  right: string
  signs?: { left: HallSign; right: HallSign } | null
  /** What happens in this rally, for a hall that answers it. */
  show?: HallShow | null
}
type Side = 'left' | 'right'

/** The dark around everything. */
export const DUSK = '#11171f'

/** On top of the wall behind the boards. */
const BASE = 1.28
const TALL = 2.35
/** The points over the name: two figures at most, so they are seen whole or not at all. */
const POINTS = 1.5
/** The figure goes up this long after the ball is down. */
const COUNT_S = 0.3
const GAP = 0.34
/** The letters are thick: so many slices, this far apart. */
const SLICES = 9
const STEP = 0.045
const PIXELS = 110
const FAMILY =
  "'Archivo Variable', Archivo, 'PingFang TC', 'Noto Sans TC', 'Noto Sans CJK TC', sans-serif"

function paint(text: string, tall: number, longest: number) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const font = `900 ${tall * PIXELS * 1.28}px ${FAMILY}`
  ctx.font = font
  const natural = Math.max(1, ctx.measureText(text).width)
  const width = Math.min(natural, longest * PIXELS)
  canvas.width = Math.ceil(width) + 8
  canvas.height = Math.ceil(tall * PIXELS * 1.34)
  ctx.font = font
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'alphabetic'
  ctx.translate(4, tall * PIXELS * 1.04)
  ctx.scale(width / natural, 1)
  ctx.fillText(text, 0, 0)
  const map = new T.CanvasTexture(canvas)
  map.anisotropy = 8
  return { map, width: canvas.width / PIXELS, height: canvas.height / PIXELS, low: tall * 0.3 }
}

/** The light that a word throws on the seats behind it. */
function glow(width: number, tall: number, up: number, color: T.Color) {
  const light = new T.Mesh(
    new T.PlaneGeometry(width + 5, tall + 4.4),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        ink: { value: color },
        lit: { value: 1 },
        size: { value: new T.Vector2(width, tall) },
      },
      vertexShader:
        'varying vec2 at;void main(){at=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform vec3 ink;uniform float lit;uniform vec2 size;varying vec2 at;
        void main(){vec2 far=max(abs(at)-size*.42,0.);float near=exp(-dot(far,far)*.95);
        gl_FragColor=vec4(ink*near*.34*lit,1.);}`,
    }),
  )
  light.position.set(0, up + tall / 2, -SLICES * STEP - 0.05)
  return light
}

/** A band of light that runs over the letters of a word. */
function gleam(map: T.Texture, plane: T.PlaneGeometry) {
  const light = new T.Mesh(
    plane,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { map: { value: map }, lit: { value: 0 }, gleam: { value: -1 } },
      vertexShader:
        'varying vec2 at;void main(){at=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D map;uniform float lit;uniform float gleam;varying vec2 at;
        void main(){float band=exp(-pow((at.x+at.y*.12-gleam)*6.5,2.));
        gl_FragColor=vec4(vec3(1.,.98,.94)*band*lit*step(.5,texture2D(map,at).a),1.);}`,
    }),
  )
  light.position.z = 0.02
  light.visible = false
  return light
}

/** One word that stands at height `up`, its middle over the origin, and looks along +z. */
function word(
  text: string,
  tall: number,
  longest: number,
  up: number,
  color: T.Color,
  deep: boolean,
  halo = color,
) {
  const group = new T.Group()
  const made = text ? paint(text, tall, longest) : null
  if (!made) return group
  group.userData.width = made.width
  const plane = new T.PlaneGeometry(made.width, made.height)
  plane.translate(0, up - made.low + made.height / 2, 0)
  const ink = (share: number) =>
    new T.MeshBasicMaterial({
      map: made.map,
      alphaTest: 0.5,
      toneMapped: false,
      userData: { ink: color.clone().multiplyScalar(share) },
    })
  if (deep) {
    const body = new T.InstancedMesh(plane, ink(0.34), SLICES)
    const at = new T.Matrix4()
    for (let i = 0; i < SLICES; i++) body.setMatrixAt(i, at.makeTranslation(0, 0, -(i + 1) * STEP))
    group.add(body)
  }
  group.add(new T.Mesh(plane, ink(1)))
  if (deep) group.add(glow(made.width, tall, up, halo), gleam(made.map, plane))
  return group
}

/** Direction from the middle of the court, how far away, and who stands there. */
const PLACES: { x: number; z: number; far: number; who: { side: Side; along: number }[] }[] = [
  ...[-1, 1].map(z => ({
    x: 0,
    z,
    far: WIDE + 0.62,
    who: [
      { side: 'left' as const, along: -5.4 },
      { side: 'right' as const, along: 5.4 },
    ],
  })),
  { x: -1, z: 0, far: LONG + 0.62, who: [{ side: 'left', along: 0 }] },
  { x: 1, z: 0, far: LONG + 0.62, who: [{ side: 'right', along: 0 }] },
]

function dispose(root: T.Object3D) {
  root.traverse(item => {
    if (!(item instanceof T.Mesh)) return
    item.geometry.dispose()
    if (item.material instanceof T.MeshBasicMaterial) item.material.map?.dispose()
    item.material.dispose()
  })
  root.clear()
}

export function createSigns() {
  const group = new T.Group()
  let shown: string | null = null
  const blocks: { side: Side; block: T.Group; before: T.Group; after: T.Group }[] = []
  const walls = PLACES.map(place => {
    const wall = new T.Group()
    wall.position.set(HALF_LENGTH + place.x * place.far, 0, HALF_WIDTH + place.z * place.far)
    group.add(wall)
    return { ...place, wall }
  })

  const clear = () => walls.forEach(({ wall }) => dispose(wall))

  /** False when it is all as before. */
  function write(kits: Kits | undefined): boolean {
    const { signs } = kits ?? {}
    // The letters are measured, so they wait for the typeface of the page.
    const ready = typeof document !== 'undefined' && document.fonts?.status !== 'loading'
    const next = signs ? JSON.stringify([kits!.left, kits!.right, signs, ready]) : ''
    if (next === shown) return false
    shown = next
    clear()
    blocks.length = 0
    if (!kits || !signs) return true
    for (const { wall, x, who } of walls)
      for (const { side, along } of who) {
        const own = new T.Color(kits[side])
        // Dark kits would vanish before the dark hall.
        const { h, s, l } = own.getHSL({ h: 0, s: 0, l: 0 })
        own.setHSL(h, s, Math.max(0.2, Math.min(0.36, l)))
        const block = new T.Group()
        const longest = x ? 10.5 : 9.4
        block.add(word(signs[side].name.toUpperCase(), TALL, longest, BASE, own, true))
        const white = new T.Color('#e8edf2')
        const { points } = signs[side]
        const [before, after] = [points, points + 1].map(value => {
          const tally = word(String(value), POINTS, longest, 0, white, true, own)
          tally.position.y = BASE + TALL + GAP
          return tally
        }) as [T.Group, T.Group]
        block.add(before, after)
        blocks.push({ side, block, before, after })
        if (x) block.rotation.y = -x * (Math.PI / 2)
        else {
          block.position.x = along
          // Seen from the other side of the court everybody still stands behind their own half.
          block.rotation.y = wall.position.z > HALF_WIDTH ? Math.PI : 0
        }
        wall.add(block)
        block.updateWorldMatrix(true, false)
      }
    return true
  }

  let point: HallMoment['point'] = null
  /** Whoever wins the point gets it: the name shines, a gleam runs over it, the figure goes up. */
  const shine = (value: HallMoment['point']) => (point = value)

  const corner = new T.Vector3()
  /** 1 when a figure is in the picture as a whole, 0 before it would be cut off. */
  function fits(block: T.Group, width: number, camera: T.Camera) {
    let out = 0
    for (const x of [-width / 2, width / 2]) {
      corner
        .set(x, BASE + TALL + GAP + POINTS, 0)
        .applyMatrix4(block.matrixWorld)
        .project(camera)
      if (corner.z > 1) return 0
      out = Math.max(out, Math.abs(corner.x), corner.y)
    }
    return 1 - T.MathUtils.smoothstep(out, 0.88, 0.98)
  }
  const ahead = new T.Vector3()
  const dusk = new T.Color(DUSK)
  /** The names in front of the camera are lit. The others step back into the dark. */
  function update(camera: T.Camera) {
    const eye = camera.position
    camera.getWorldDirection(ahead).setY(0).normalize()
    for (const { wall, x, z, far } of walls) {
      const open = (eye.x - HALF_LENGTH) * x + (eye.z - HALF_WIDTH) * z < far - 3
      const lit = T.MathUtils.smoothstep(ahead.x * x + ahead.z * z, 0.5, 0.78)
      wall.visible = open && lit > 0
      if (!wall.visible) continue
      for (const { side, block, before, after } of blocks) {
        if (block.parent !== wall) continue
        const share = point?.strength ?? 0
        const wins = point?.side === side
        const counted = wins ? point!.since - COUNT_S : -1
        before.visible = counted < 0
        after.visible = !before.visible
        const tally = before.visible ? before : after
        const whole = fits(block, tally.userData.width ?? 0, camera)
        const pop = before.visible ? 1 : 1 + 0.45 * Math.exp(-Math.max(0, counted) * 7)
        tally.scale.setScalar(Math.max(0.001, whole * pop))
        if (whole < 0.02) tally.visible = false
        // It beats twice and then calms down.
        const beat = wins ? 0.75 + 0.25 * Math.cos(Math.min(point!.since, 1.6) * Math.PI * 2.5) : 0
        const bright = point ? (wins ? 1 + 0.6 * share * beat : 1 - 0.7 * share) : 1
        block.traverse(item => {
          if (!(item instanceof T.Mesh)) return
          const { material } = item
          if (!(material instanceof T.ShaderMaterial))
            return void material.color
              .copy(dusk)
              .lerp(material.userData.ink, lit)
              .multiplyScalar(bright)
          const { lit: power, gleam } = material.uniforms
          if (!gleam) power!.value = lit * (wins ? 1 + 2.4 * share * beat : bright)
          else {
            power!.value = wins ? lit * share : 0
            gleam.value = wins ? ((point!.since / 1.15) % 1) * 1.7 - 0.35 : -1
            item.visible = power!.value > 0
          }
        })
      }
    }
  }
  return { group, write, shine, update }
}
