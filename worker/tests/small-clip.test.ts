import { describe, expect, it } from 'vitest'
import { buildSmallClipFfmpegArgs, smallClipKey } from '../src/media/clip-timing.js'

describe('the clip for phones', () => {
  it('keeps the time of every frame and never makes a small film larger', () => {
    const args = buildSmallClipFfmpegArgs('in.mp4', 'out.mp4')
    const after = (name: string) => args[args.indexOf(name) + 1]
    expect(after('-fps_mode')).toBe('passthrough')
    expect(after('-enc_time_base:v')).toBe('demux')
    expect(after('-vf')).toBe("scale=-2:'min(540,ih)'")
    expect(args.at(-1)).toBe('out.mp4')
  })
  it('lies beside the clip', () => {
    expect(smallClipKey('clips/a/b.mp4')).toBe('clips/a/b.small.mp4')
  })
})
