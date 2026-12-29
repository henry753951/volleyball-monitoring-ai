import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

/**
 * Whoever looks for something finds it by the part of the product it belongs to, under the same name
 * in every folder. A new part gets its name here once and may then be used in all of them.
 */
const PARTS = [
  'annotate',
  'app',
  'coach',
  'court',
  'director',
  'match',
  'media',
  'replay',
  'scout',
  'stage',
]
/** `twin` is the players and the court in three dimensions, a library of its own. */
const ALSO = { utils: [], composables: [], lib: ['twin'] }

const inside = (folder: string) =>
  readdirSync(fileURLToPath(new URL(folder, import.meta.url)), { withFileTypes: true })

it.each(Object.entries(ALSO))(
  '%s has one folder for each part and nothing beside them',
  (at, also) => {
    const entries = inside(`./${at}/`)
    expect(entries.filter(entry => !entry.isDirectory()).map(entry => entry.name)).toEqual([])
    const unknown = entries
      .map(entry => entry.name)
      .filter(name => ![...PARTS, ...also].includes(name))
    expect(unknown).toEqual([])
  },
)

it('names a component after its folder, so that <StageFeed> is stage/StageFeed.vue', () => {
  const loose = inside('./components/').filter(entry => !entry.isDirectory())
  expect(loose.map(entry => entry.name)).toEqual([])
})
