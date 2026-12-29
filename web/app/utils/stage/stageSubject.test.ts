import { expect, it } from 'vitest'
import type { StageScene } from '~/lib/stage/stageLink'
import { routesTitle, sameSubject } from './stageSubject'

const intro: StageScene = { kind: 'player', rosterEntryId: 'p19' }
const reel = (rosterEntryId: string | null): StageScene => ({
  kind: 'reel',
  reel: 'best',
  setNumber: null,
  rosterEntryId,
})
const routes = (rosterEntryId: string | null): StageScene => ({
  kind: 'routes',
  side: 'home',
  rosterEntryId,
  show: 'serve',
})

it('knows two scenes of the same player', () => {
  expect(sameSubject(intro, reel('p19'))).toBe(true)
  expect(sameSubject(reel('p19'), routes('p19'))).toBe(true)
  expect(sameSubject(intro, reel('p8'))).toBe(false)
  expect(sameSubject(reel(null), routes(null))).toBe(false)
  expect(sameSubject(intro, { kind: 'live' })).toBe(false)
})
it('says whose ball routes they are, also with a kind chosen', () => {
  expect(routesTitle('all', '19')).toBe('19 號 球路')
  expect(routesTitle('serve', '19')).toBe('19 號 發球')
  expect(routesTitle('all', null)).toBe('全部球路')
})
