import { describe, expect, it } from 'vitest'
import {
  parseRallyScanResult,
  settleFollow,
  withoutOverlap,
} from '../src/roles/rally-scan-worker.js'
import { canonicalJson, sha256Hex } from '../src/services/reid-artifacts.js'

const request = {
  provider_job_id: 'job-1',
  scan_run_id: 'run-1',
  recipe_namespace: 'rally-scan/player-ball-temporal-v1',
  core_start_us: '300000000',
  core_end_us: '600000000',
}
const result = (proposals: Array<[number, number]>, override: Record<string, unknown> = {}) => {
  const body = {
    schema_version: '1.0.0',
    ...request,
    proposals: proposals.map(([start, end]) => ({
      start_capture_time_us: String(start * 1_000_000),
      end_capture_time_us: String(end * 1_000_000),
      confidence_permille: 900,
    })),
    ...override,
  }
  return { ...body, content_sha256: sha256Hex(canonicalJson(body)) }
}

describe('rally scan results', () => {
  it('accepts a rally centred in the core even when it crosses the edge', () => {
    expect(parseRallyScanResult(result([[295, 310]]), request)).toEqual([
      { startUs: 295_000_000n, endUs: 310_000_000n, confidencePermille: 900, servingSide: null },
    ])
  })
  it.each([
    ['outside the core', result([[280, 299]]), /outside its core/],
    [
      'overlapping',
      result([
        [310, 330],
        [325, 340],
      ]),
      /ordered and disjoint/,
    ],
    ['another scan', result([], { scan_run_id: 'run-2' }), /scan_run_id passthrough/],
    ['tampered', { ...result([[310, 330]]), content_sha256: 'a'.repeat(64) }, /content hash/],
    ['malformed', { proposals: [] }, /schema validation/],
  ])('rejects a result that is %s', (_name, value, message) => {
    expect(() => parseRallyScanResult(value, request)).toThrow(message)
  })
  it('keeps the earlier proposal when neighbouring chunks disagree on a boundary', () => {
    const [kept, dropped] = parseRallyScanResult(
      result([
        [310, 330],
        [340, 350],
      ]),
      request,
    )
    expect(
      withoutOverlap([kept!, dropped!], [{ startUs: 345_000_000n, endUs: 360_000_000n }]),
    ).toEqual([kept])
  })
})

describe('following media while it arrives', () => {
  const seconds = (value: number) => BigInt(value * 1_000_000)
  const rally = (start: number, end: number) => ({
    startUs: seconds(start),
    endUs: seconds(end),
    confidencePermille: 900,
  })
  const range = { startUs: 0n, endUs: seconds(60), closed: false, decidedUs: 0n }

  it('believes finished rallies and looks again at the one being played', () => {
    const result = settleFollow([rally(5, 20), rally(45, 60)], range)
    expect(result.finished).toEqual([rally(5, 20)])
    expect(result.openStartUs).toBe(seconds(45))
    expect(result.cursorUs).toBe(seconds(45))
  })
  it('tells who serves the rally that is being played', () => {
    const [open] = parseRallyScanResult(
      result([], {
        proposals: [
          {
            start_capture_time_us: '345000000',
            end_capture_time_us: '360000000',
            confidence_permille: 900,
            serving_side: 'right',
          },
        ],
      }),
      request,
    )
    expect(settleFollow([open!], { ...range, endUs: seconds(360) })).toMatchObject({
      finished: [],
      openStartUs: seconds(345),
      openServingSide: 'RIGHT',
    })
    expect(settleFollow([], range).openServingSide).toBeNull()
  })
  it('waits for the quiet after a rally, but not when nothing follows', () => {
    expect(settleFollow([rally(40, 58)], range).finished).toEqual([])
    const last = settleFollow([rally(40, 58)], { ...range, closed: true })
    expect(last.finished).toEqual([rally(40, 58)])
    expect(last.cursorUs).toBe(seconds(60))
  })
  it('cuts a start that reaches into the rally before it', () => {
    const result = settleFollow([rally(19, 40)], { ...range, decidedUs: seconds(20) })
    expect(result.finished).toEqual([rally(20, 40)])
  })
  it('never goes back', () => {
    const late = { ...range, startUs: seconds(58) }
    expect(settleFollow([], late).cursorUs).toBe(seconds(58))
  })
})
