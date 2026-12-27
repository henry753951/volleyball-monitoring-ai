import { describe, expect, it } from 'vitest'
import { coachMotion, coachProfile, sameProfile, savedCoachProfile } from './coachLayers'
import { showsOriginalView, motionDefaults } from './motionLayers'
import { allowsMotionOption, motionDetailSettings, toggleMotion } from './motionSwitches'
describe('layer presets and view changes', () => {
  it('never opts a coach in to automatic replay from an old stage setting', () => {
    expect(coachMotion({ ...motionDefaults, autoHighlight: true }).reprise).toBe('off')
    expect(coachMotion({ view: 'split', angle: 200 })).toMatchObject({ view: 'figure', angle: 180 })
    expect(savedCoachProfile(null)).toBeNull()
  })
  it('saves the layer choices independently from the current camera and follow-up', () => {
    const preset = coachProfile('技術')
    const restored = savedCoachProfile(JSON.parse(JSON.stringify(preset)))!
    restored.motion.view = 'window'
    restored.motion.reprise = 'orbit'
    expect(sameProfile(restored, preset)).toBe(true)
    restored.motion.skeleton = false
    expect(sameProfile(restored, preset)).toBe(false)
  })
  it('never paints source graphics on a cropped, synthetic or reprise image', () => {
    for (const view of ['video', 'window', 'follow', 'figure', 'split'] as const) {
      expect(showsOriginalView(view, true, true)).toBe(false)
      expect(showsOriginalView(view, false, false)).toBe(true)
      expect(showsOriginalView(view, true, false)).toBe(['video', 'window'].includes(view))
    }
  })
  it('preserves existing whole-scene settings when one mask is disabled', () => {
    for (const scope of ['stage', 'annotation'] as const) {
      const detail = motionDetailSettings({ ...motionDefaults, masks: true }, scope)
      expect(toggleMotion(detail, 'maskNet')).toMatchObject({
        maskNet: false,
        maskBall: true,
        maskCourt: true,
        masks: true,
      })
      expect(allowsMotionOption({ ...detail, view: 'follow' }, scope, 'maskNet')).toBe(false)
    }
  })
})
