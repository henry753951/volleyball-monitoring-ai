/** The people of the hall as files: bodies, hair and pictures, in the packing of whoever made them. */

/** Our matches are played by men; `f` brings the women. */
export const SEX: 'm' | 'f' = 'm'
const HOME = '/people/'

export type Point = [number, number, number]
type Rect = [x: number, y: number, width: number, height: number]
type Region =
  | 'face'
  | 'neck'
  | 'jf'
  | 'jb'
  | 'sleeve'
  | 'pad'
  | 'sf'
  | 'sb'
  | 'shoe'
  | 'sock'
  | 'sole'
export interface Person {
  name: string
  sex: 'm' | 'f'
  hair: string
  dye: string
  height: number
  /** Where the 22 turning points are at rest: metres, z up, looking along +y. */
  joints: Point[]
  /** Five fingers of each hand, left first: three joints and the tip. */
  fingers: Point[][][]
}
type Numbers = Uint8Array | Uint16Array | Int8Array | Int16Array
type Packed = [
  type: 'u8' | 'u16' | 'i8' | 'i16',
  count: number,
  width: number,
  step: number,
  plus: string | null,
  part: string,
]
export interface Table {
  version: string
  bones: string[]
  rects: Record<Region, Rect>
  /** The pictures of a person are this many units wide. */
  unit: number
  sex: Record<'m' | 'f', { px: number; top: number; chest: number }>
  people: Person[]
  hair: Record<string, { part: string }>
  where: Record<string, Packed>
}
export interface Album {
  table: Table
  people: Person[]
  /** Numbers by name: `m.uv`, `Marco.at` … */
  data: Record<string, Numbers>
  picture(name: string): Promise<ImageBitmap>
}

const KINDS = { u8: Uint8Array, u16: Uint16Array, i8: Int8Array, i16: Int16Array }

/** Each column holds the steps from one point to the next, all low bytes first, then the high ones. */
export function unpack(
  bytes: Uint8Array,
  where: Table['where'],
  part: string,
  data: Album['data'],
) {
  let at = 0
  for (const [name, [type, count, width, step, plus, of]] of Object.entries(where)) {
    if (of !== part) continue
    const out = new KINDS[type](count)
    const base = plus ? data[plus] : undefined
    const signed = type[0] === 'i'
    const most = type === 'i8' ? 127 : 32_767
    for (let column = 0; column < width; column++) {
      let value = 0
      for (let i = column; i < count; i += width, at++) {
        const coded = bytes[at]! | (bytes[at + count]! << 8)
        value = ((value + ((coded >>> 1) ^ -(coded & 1))) << 16) >> 16
        const sum = value * step + (base ? base[i]! : 0)
        out[i] = signed ? Math.min(most, Math.max(-most, sum)) : sum & 65_535
      }
    }
    at += count
    data[name] = out
  }
  return data
}

async function file(name: string, version?: string) {
  const answer = await fetch(HOME + name + (version ? '?v=' + version : ''))
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`)
  return answer
}
async function part(table: Table, name: string, data: Album['data']) {
  const { body } = await file(name + '.bin', table.version)
  const bytes = await new Response(body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return unpack(new Uint8Array(bytes), table.where, name, data)
}

export async function openAlbum(): Promise<Album> {
  const table: Table = await (await file('people.json')).json()
  const data: Album['data'] = {}
  await Promise.all([part(table, SEX, data), part(table, 'both', data)])
  const pictures = new Map<string, Promise<ImageBitmap>>()
  return {
    table,
    people: table.people.filter(person => person.sex === SEX),
    data,
    picture(name) {
      let found = pictures.get(name)
      if (!found) {
        found = file(name + '.webp', table.version)
          .then(answer => answer.blob())
          .then(blob =>
            createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }),
          )
        pictures.set(name, found)
      }
      return found
    },
  }
}
