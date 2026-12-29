/** What stands around the court: the names of the two teams as tall letters, and a figure or two.
 *
 * Every team stands behind its own half. Whatever is between the camera and the court is left out. */
import * as T from 'three'
import { HALF_LENGTH, HALF_WIDTH } from '../court/courtCamera'

export interface HallSign {
  name: string
  /** A short line over the name, such as the sets that were won. */
  note: string
}
export interface Kits {
  left: string
  right: string
  signs?: { left: HallSign; right: HallSign } | null
}
type Side = 'left' | 'right'

/** The dark around everything. */
export const DUSK = '#11171f'

const TALL = 2.5
const NOTE = 0.62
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

/** One word that stands at height `up`, its middle over the origin, and looks along +z. */
function word(
  text: string,
  tall: number,
  longest: number,
  up: number,
  color: T.Color,
  deep: boolean,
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
  return group
}

/** Direction from the middle of the court, how far away, and who stands there. */
const PLACES: { x: number; z: number; far: number; who: { side: Side; along: number }[] }[] = [
  ...[-1, 1].map(z => ({
    x: 0,
    z,
    far: HALF_WIDTH + 4.6,
    who: [
      { side: 'left' as const, along: -6 },
      { side: 'right' as const, along: 6 },
    ],
  })),
  { x: -1, z: 0, far: HALF_LENGTH + 5.6, who: [{ side: 'left', along: 0 }] },
  { x: 1, z: 0, far: HALF_LENGTH + 5.6, who: [{ side: 'right', along: 0 }] },
]

export function createSigns() {
  const group = new T.Group()
  let shown = ''
  const walls = PLACES.map(place => {
    const wall = new T.Group()
    wall.position.set(HALF_LENGTH + place.x * place.far, 0, HALF_WIDTH + place.z * place.far)
    group.add(wall)
    return { ...place, wall }
  })

  function clear() {
    for (const { wall } of walls) {
      wall.traverse(item => {
        if (!(item instanceof T.Mesh)) return
        item.geometry.dispose()
        item.material.map?.dispose()
        item.material.dispose()
      })
      wall.clear()
    }
  }

  function write(kits: Kits | undefined) {
    const { signs } = kits ?? {}
    // The letters are measured, so they wait for the typeface of the page.
    const ready = typeof document !== 'undefined' && document.fonts?.status !== 'loading'
    const next = signs ? JSON.stringify([kits, ready]) : ''
    if (next === shown) return
    shown = next
    clear()
    if (!kits || !signs) return
    for (const { wall, x, who } of walls)
      for (const { side, along } of who) {
        const own = new T.Color(kits[side])
        // Dark kits would vanish before the dark hall.
        const { h, s, l } = own.getHSL({ h: 0, s: 0, l: 0 })
        own.setHSL(h, s, Math.max(0.2, Math.min(0.36, l)))
        const block = new T.Group()
        const longest = x ? 13 : 10.4
        block.add(word(signs[side].name.toUpperCase(), TALL, longest, 0, own, true))
        block.add(word(signs[side].note, NOTE, longest, TALL + GAP, new T.Color('#7d8791'), false))
        if (x) block.rotation.y = -x * (Math.PI / 2)
        else {
          block.position.x = along
          // Seen from the other side of the court everybody still stands behind their own half.
          block.rotation.y = wall.position.z > HALF_WIDTH ? Math.PI : 0
        }
        wall.add(block)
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
      wall.traverse(item => {
        if (item instanceof T.Mesh)
          item.material.color.copy(dusk).lerp(item.material.userData.ink, lit)
      })
    }
  }
  return { group, write, update }
}
