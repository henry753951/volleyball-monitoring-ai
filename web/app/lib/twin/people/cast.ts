/**
 * Who plays: the album of people is opened once, and everybody is dressed before the first picture.
 *
 * Until then, and where the files are missing, `figure.ts` stands in.
 */
import type * as T from 'three'
import { openAlbum, type Album, type Person } from './album'
import { tailor } from './body'
import { dress } from './kit'
import { bodyMatter, hairMatter, relief } from './matter'
import type { Look } from './actor'

export interface Player {
  color: string
  jersey?: string | null
  /** Tells those apart whose number nobody has read. */
  who?: number | null
}
export interface Studio {
  bones: string[]
  /** Null until this player is dressed; asking begins it. `size` is the side of the picture. */
  look(player: Player, size: number): Look | null
  /** The same for whoever can wait. */
  dressed(player: Player, size: number): Promise<Look>
}
/** So many dressed players are kept: two teams with everybody from the bench. */
const MOST_LOOKS = 40

async function open(): Promise<Studio> {
  const album: Album = await openAlbum()
  const { people, table } = album
  const body = tailor(album)
  const folds = relief(await album.picture('wrinkles_' + people[0]!.sex))
  const hair = new Map<string, T.MeshStandardMaterial>()
  const looks = new Map<string, { ready: Look | null; made: Promise<Look> }>()

  async function make(person: Person, color: string, number: number | null, size: number) {
    const [map, strands] = await Promise.all([
      dress(album, person, color, number, size),
      album.picture('hair_' + person.hair),
    ])
    let mane = hair.get(person.name)
    if (!mane) hair.set(person.name, (mane = hairMatter(strands, person.dye)))
    return { body: body(person), matter: { body: bodyMatter(map, folds), hair: mane } }
  }
  function ask({ color, jersey, who }: Player, size: number) {
    const number = jersey && /^\d{1,2}$/.test(jersey) ? Number(jersey) : null
    const index = castFor(number ?? who ?? 0, color, people.length)
    const id = `${color} ${number} ${index} ${size}`
    let look = looks.get(id)
    if (look) return look
    if (looks.size >= MOST_LOOKS) forget()
    const made = make(people[index]!, color, number, size)
    look = { ready: null, made }
    looks.set(id, look)
    made.then(
      ready => {
        look!.ready = ready
        tell()
      },
      () => looks.delete(id),
    )
    return look
  }
  function forget() {
    const [id, look] = looks.entries().next().value!
    looks.delete(id)
    look.ready?.matter.body.map?.dispose()
    look.ready?.matter.body.dispose()
  }
  return {
    bones: table.bones,
    look: (...given) => ask(...given).ready,
    dressed: (...given) => ask(...given).made,
  }
}

/** The same number of the same team is always played by the same person. */
export function castFor(number: number, color: string, people: number) {
  const team = [...color].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7) >>> 0
  return (Math.abs(number) * 5 + team) % people
}

const listeners = new Set<() => void>()
const tell = () => listeners.forEach(listener => listener())
/** A picture that stands still has to be drawn again when somebody is dressed. */
export function onDressed(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

let studio: Studio | null | undefined
let opening: Promise<void> | undefined
export function callPeople() {
  opening ??= open().then(
    found => {
      studio = found
      tell()
    },
    () => {
      studio = null
      tell()
    },
  )
  return opening
}
/** `undefined` while the files are on their way, `null` when there are none. */
export const people = () => studio
