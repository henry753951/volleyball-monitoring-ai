import { describe, expect, it, vi } from 'vitest'
import type { MotionMedia } from '../../utils/motionLayers'
import type { Segments } from '../../composables/useMotionMedia'
import type { Edit } from './refine'
import { impactFlash, impactMask } from './impact'

describe('the deciding contact', () => {
  const people = [
    { id: 1, sourceId: 45, box: [10, 10, 80, 175] },
    { id: 2, sourceId: 75, box: [90, 10, 155, 175] },
  ]
  const media = { frames: [{ people }, { people }, { people: [] }] } as MotionMedia
  const mask = { people: { 45: [[[11, 10]]], 75: [[[120, 20]]] } } as unknown as Segments
  const edit = {
    trackId: 1,
    hitFrame: 0,
    block: { trackId: 2, frame: 1 },
    script: { hit: 2, decide: 2.05 },
  } as Edit
  it('uses the source instance and hands the outline to the winning blocker at contact', () => {
    expect(impactMask(media, 0, mask, edit)).toBe(mask.people[45])
    expect(impactMask(media, 1, mask, edit)).toBe(mask.people[75])
    expect(impactMask(media, 1, mask, { ...edit, script: { ...edit.script, decide: 2 } })).toBe(
      mask.people[45],
    )
  })
  it('does not borrow the previous mask or another player', () => {
    expect(impactMask(media, 2, mask, edit)).toBeUndefined()
    expect(impactMask(media, 0, null, edit)).toBeUndefined()
    expect(impactMask(media, 0, mask, { ...edit, trackId: null })).toBeUndefined()
  })
  it('anchors the flash to the projected ball only during the hold', () => {
    const ctx = {
      translate: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    for (const time of [undefined, 0, 0.35, 1]) impactFlash(ctx, 356, 205, 720, time)
    expect(ctx.translate).toHaveBeenCalledExactlyOnceWith(356, 205)
    expect(ctx.restore).toHaveBeenCalledTimes(1)
  })
})
