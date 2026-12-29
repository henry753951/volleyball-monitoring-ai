import { describe, expect, it, vi } from 'vitest'
import type { MotionMedia } from '~/utils/replay/motionLayers'
import type { Segments } from '~/composables/replay/useMotionMedia'
import type { Edit } from './refine'
import { bodyShapes } from './aura'
import { impactFlash } from '~/utils/replay/ballLight'
import { impactMask } from './impact'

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
  it('uses the source instance and stays with whoever wins the point', () => {
    expect(impactMask(media, 0, mask, edit)).toBe(mask.people[75])
    expect(impactMask(media, 1, mask, edit)).toBe(mask.people[75])
    expect(impactMask(media, 1, mask, { ...edit, script: { ...edit.script, decide: 2 } })).toBe(
      mask.people[45],
    )
  })
  it('does not borrow the previous mask or another player', () => {
    expect(impactMask(media, 2, mask, edit)).toBeUndefined()
    expect(impactMask(media, 0, null, edit)).toBeUndefined()
    const spike = { ...edit, trackId: null, script: { ...edit.script, decide: 2 } }
    expect(impactMask(media, 0, mask, spike)).toBeUndefined()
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
  it('takes the body for the outline and leaves out the specks beside it', () => {
    const square = (at: number, size: number) =>
      [
        [at, at],
        [at + size, at],
        [at + size, at + size],
        [at + size / 2, at + size],
        [at, at + size],
      ] as const
    expect(bodyShapes([square(0, 100), square(120, 40), square(200, 6)])).toHaveLength(2)
    expect(bodyShapes([])).toEqual([])
  })
})
