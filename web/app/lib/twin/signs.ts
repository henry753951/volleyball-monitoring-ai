/** The names of the two teams as tall letters on the wall before the stands, and a figure or two.
 *
 * Every team stands behind its own half. Whatever is between the camera and the court is left out. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'
import { LONG, WIDE } from './arena'
import type { HallMoment, HallShow } from './show'

export interface HallSign {
  name: string
  /** A short line over the name, such as the sets that were won. */
  note: string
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
const NOTE = 0.62
/** A speed stands there for a moment instead of the note, and larger. */
const CRY = 1.25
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
  if (deep) group.add(glow(made.width, tall, up, halo))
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
  let cried: string | null = null
  const blocks: {
    side: Side
    longest: number
    ink: T.Color
    note: T.Object3D
    cry: T.Group
    block: T.Group
  }[] = []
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
    cried = null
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
        const note = word(
          signs[side].note,
          NOTE,
          longest,
          BASE + TALL + GAP,
          new T.Color('#7d8791'),
          false,
        )
        const cry = new T.Group()
        block.add(note, cry)
        blocks.push({ side, longest, ink: own, note, cry, block })
        if (x) block.rotation.y = -x * (Math.PI / 2)
        else {
          block.position.x = along
          // Seen from the other side of the court everybody still stands behind their own half.
          block.rotation.y = wall.position.z > HALF_WIDTH ? Math.PI : 0
        }
        wall.add(block)
      }
    return true
  }

  let point: HallMoment['point'] = null
  /** The words of the moment stand over the team that they are about. */
  function cry(moment: HallMoment | null) {
    point = moment?.point ?? null
    const { words } = moment ?? {}
    const next = words ? words.side + words.text : ''
    if (next !== cried) {
      cried = next
      for (const { side, longest, ink, note, cry: own } of blocks) {
        dispose(own)
        note.visible = side !== words?.side
        if (words?.side !== side) continue
        own.add(
          word(words.text, CRY, longest, BASE + TALL + GAP, new T.Color('#f4f7fa'), true, ink),
        )
      }
    }
    if (!words) return
    // It comes up from behind the name.
    const up = 1 - (1 - Math.min(1, words.since / 0.28)) ** 3
    for (const { cry: own } of blocks) {
      own.position.y = (up - 1) * CRY
      own.scale.setScalar(0.7 + 0.3 * up)
    }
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
      for (const { side, block } of blocks) {
        if (block.parent !== wall) continue
        // The winner of the point shines, the other side steps back.
        const share = point?.strength ?? 0
        const shine = point ? (point.side === side ? 1 + 1.1 * share : 1 - 0.65 * share) : 1
        block.traverse(item => {
          if (!(item instanceof T.Mesh)) return
          const { material } = item
          if (material instanceof T.ShaderMaterial) material.uniforms.lit!.value = lit * shine
          else material.color.copy(dusk).lerp(material.userData.ink, lit).multiplyScalar(shine)
        })
      }
    }
  }
  return { group, write, cry, update }
}
