import { expect, it } from 'vitest'
import { planHighlight } from '../replay/highlightScript'
import { evenClock, followTempo, replayWindow } from './stageCloseUp'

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

it('runs evenly after the hold while the film gets going', () => {
  const clock = evenClock()
  const video = { currentTime: 4.01, paused: true, playbackRate: 0.4 }
  expect(clock({ ...hit, impact: 0.99 }, video, 1_000)).toBe(4)
  video.paused = false
  // The player stands for three pictures and then hurries on.
  const film = [4.01, 4.01, 4.01, 4.028, 4.035, 4.042, 4.048, 4.055, 4.062]
  let last = 4
  film.forEach((currentTime, i) => {
    const at = clock(hit, { ...video, currentTime }, 1_017 + i * 17)
    expect(at).toBeGreaterThan(last)
    expect(at - last).toBeLessThan(0.0095)
    last = at
  })
  expect(clock(hit, { ...video, currentTime: 6 }, 1_200)).toBe(6)
})
