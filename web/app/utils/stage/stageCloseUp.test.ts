import { expect, it } from 'vitest'
import { planHighlight } from '../replay/highlightScript'
import { followTempo, replayWindow } from './stageCloseUp'

const hit = {
  trackId: 4,
  hitFrame: 240,
  seconds: 4,
  freezeAt: 4,
  twin: true,
  script: planHighlight({ hit: 4, dead: 5, film: 10 }),
}
it('keeps the script, and shortens it only to the film there really is', () => {
  expect(replayWindow(hit, 10)).toBe(hit)
  const short = replayWindow(hit, 4.4)!
  expect(short).toMatchObject({ trackId: 4, script: { start: 3 } })
  expect(short.script.end).toBeCloseTo(4.35)
  expect(short.script.dead).toBe(short.script.end)
  expect(short.script.back).toBeCloseTo(4.175)
  expect(hit.script.end).toBeCloseTo(6.2)
})
it('never starts a highlight that the film cannot show', () => {
  expect(replayWindow(hit, NaN)).toBeNull()
  expect(replayWindow(hit, 4)).toBeNull()
  expect(replayWindow(null, 4)).toBeNull()
})
it('sets the speed of the script and leaves the player alone in between', () => {
  const video = document.createElement('video')
  const rates = { slow: 0.4, real: 1 }
  let changes = 0
  let rate = 1
  Object.defineProperty(video, 'playbackRate', {
    get: () => rate,
    set: value => {
      rate = value
      changes += 1
    },
  })
  for (let at = 3; at < 6.2; at += 1 / 60) {
    video.currentTime = at
    followTempo(video, hit.script, rates)
  }
  expect(rate).toBeCloseTo(1, 1)
  expect(changes).toBeGreaterThan(4)
  expect(changes).toBeLessThan(45)
})
