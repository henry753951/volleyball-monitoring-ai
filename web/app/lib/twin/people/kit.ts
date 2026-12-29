/** Skin, clothes and number of one player in one picture. */
import * as T from 'three'
import type { Album, Person } from './album'

export interface Colours {
  shirt: string
  side: string
  trim: string
  shorts: string
  ink: string
}
const [PADS, SOCKS, SHOES, SOLES] = ['#15171c', '#eceae4', '#efeeea', '#cfc8b6']

export function kitOf(color: string): Colours {
  // Cloth is darker than the same colour on a screen.
  const shirt = new T.Color(color).multiplyScalar(0.72)
  const tone = shirt.getHSL({ h: 0, s: 0, l: 0 }, T.SRGBColorSpace)
  const light = tone.l > 0.55
  const side = shirt.clone().lerp(new T.Color('#0a0d14'), light ? 0.5 : 0.62)
  return {
    shirt: '#' + shirt.getHexString(),
    side: '#' + side.getHexString(),
    trim: light ? '#20242c' : '#f1f1ee',
    shorts: '#14161c',
    ink: light ? '#12161d' : '#ffffff',
  }
}

function canvas(width: number, height: number) {
  const made = document.createElement('canvas')
  made.width = width
  made.height = height
  return made
}

export async function dress(
  album: Album,
  person: Person,
  color: string,
  number: number | null,
  size: number,
) {
  const { table } = album
  const { sex } = person
  const [skin, shade, panel, trim, seams] = await Promise.all(
    [`skin_${person.name}`, ...['shade', 'panel', 'trim', 'base'].map(n => `${n}_${sex}`)].map(
      album.picture,
    ),
  )
  const sheet = canvas(size, size)
  const ink = sheet.getContext('2d')!
  const half = size / 2
  const zoom = size / table.unit
  const colours = kitOf(color)
  const at = (name: keyof typeof table.rects) =>
    table.rects[name].map(value => value * zoom) as [number, number, number, number]
  const fill = (paint: string, ...names: (keyof typeof table.rects)[]) => {
    ink.fillStyle = paint
    for (const name of names) ink.fillRect(...at(name))
  }
  ink.imageSmoothingQuality = 'high'
  ink.drawImage(skin!, 0, 0, size, half)
  fill(colours.shirt, 'jf', 'jb', 'sleeve')
  fill(colours.shorts, 'sf', 'sb')
  fill(PADS, 'pad')
  fill(SHOES, 'shoe')
  fill(SOCKS, 'sock')
  fill(SOLES, 'sole')

  // The pictures of panels and hems are masks: they take the colour of the kit.
  const lay = (mask: ImageBitmap, paints: [keyof typeof table.rects, string][]) => {
    const layer = canvas(size, half)
    const pen = layer.getContext('2d')!
    for (const [name, paint] of paints) {
      const [x, y, w, h] = at(name)
      pen.fillStyle = paint
      pen.fillRect(x, y - half, w, h)
    }
    pen.globalCompositeOperation = 'destination-in'
    pen.drawImage(mask, 0, 0, size, half)
    ink.drawImage(layer, 0, half)
  }
  lay(panel!, [
    ['jf', colours.side],
    ['jb', colours.side],
    ['shoe', colours.shirt],
  ])
  lay(trim!, [
    ['jf', colours.trim],
    ['jb', colours.trim],
    ['sleeve', colours.trim],
    ['sf', colours.trim],
    ['sb', colours.trim],
  ])

  const { px, top, chest } = table.sex[sex]
  /** A number of `tall` metres, its middle `height` metres over the floor. */
  const write = (name: 'jf' | 'jb', height: number, tall: number, widest: number) => {
    const [x, y, w] = at(name)
    ink.save()
    ink.translate(x + w / 2, y + (6 + (top - height) * px) * zoom)
    ink.font = `800 ${Math.round(tall * px * zoom * 1.38)}px Archivo,"Helvetica Neue",Arial,sans-serif`
    ink.textAlign = 'center'
    ink.textBaseline = 'middle'
    ink.scale(Math.min(1, (widest * px * zoom) / ink.measureText(String(number)).width), 1)
    ink.fillStyle = colours.ink
    ink.fillText(String(number), 0, 0)
    ink.restore()
  }
  if (number !== null) {
    write('jf', chest - 0.12, 0.12, 0.2)
    write('jb', chest - 0.17, 0.2, 0.3)
  }

  // Seams, and the dark that always lies in folds of the body.
  ink.globalCompositeOperation = 'multiply'
  ink.drawImage(seams!, 0, half, size, half)
  const [wide, high] = [shade!.width, shade!.height / 2]
  ink.globalAlpha = 0.7
  ink.drawImage(shade!, 0, 0, wide, high, 0, 0, size, half)
  ink.globalAlpha = 0.45
  ink.drawImage(shade!, 0, high, wide, high, 0, half, size, half)

  const texture = new T.CanvasTexture(sheet)
  texture.flipY = false
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
