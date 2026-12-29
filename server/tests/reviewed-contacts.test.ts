import { describe, expect, it } from 'vitest'
import { displayResult } from '../src/services/display-result.js'
import { effectiveContactTimeUs } from '../src/services/effective-contact-frame.js'
import { markOfContact } from '../src/services/effective-contact-mark.js'
import { reviewedTouches } from '../src/services/match-automation.js'

const manifest = { fpsNum: 60, fpsDen: 1 }

describe('the time of a contact', () => {
  it('is worked out from the frame when a person added or moved it', () => {
    expect(effectiveContactTimeUs(null, 300n, manifest)).toBe(5_000_000n)
    expect(effectiveContactTimeUs(5_000_000n, 420n, manifest)).toBe(7_000_000n)
    expect(effectiveContactTimeUs(5_000_123n, undefined, manifest)).toBe(5_000_123n)
  })
})

describe('what a person marked', () => {
  const contact = (sequenceIndex: number, source: string | null) => ({
    keyPointId: source ?? `ai-${sequenceIndex}`,
    sourceKeyPointId: source,
    sequenceIndex,
  })
  const marks = [
    { submissionKeyPointId: 'h1', ordinal: 1 },
    { submissionKeyPointId: 'h2', ordinal: 2 },
  ]
  it('stays with its own contact when the model adds one before it', () => {
    const contacts = [contact(0, null), contact(1, 'h1'), contact(2, 'h2')]
    expect(contacts.map(markOfContact(contacts, marks))).toEqual([null, marks[0], marks[1]])
  })
  it('follows the order in the analysis of another submission', () => {
    const contacts = [contact(0, 'old-1'), contact(1, null)]
    expect(contacts.map(markOfContact(contacts, marks))).toEqual(marks)
  })
})

describe('the film and the analysis of a page', () => {
  it('belong to the same cut', () => {
    const before = { analysisRuns: [{ id: 'old', status: 'COMPLETED' }], clipJobs: ['old film'] }
    const cut = {
      analysisRuns: [] as { id: string; status: string }[],
      analysisSourceRun: null,
      clipJobs: ['new film'],
      supersedes: before,
    }
    expect(displayResult(cut)).toMatchObject({ analysis: { id: 'old' }, clip: 'old film' })
    const analysed = { ...cut, analysisRuns: [{ id: 'new', status: 'COMPLETED' }] }
    expect(displayResult(analysed)).toMatchObject({ analysis: { id: 'new' }, clip: 'new film' })
    expect(displayResult({ ...cut, supersedes: null })).toMatchObject({
      analysis: null,
      clip: 'new film',
    })
  })
})

describe('the touches that decide a point', () => {
  const touch = (keyPointId: string, frame: bigint, courtX: number, label: string) => ({
    keyPointId,
    anchorFrameIndex: frame,
    resolvedFrameIndex: null,
    actors: [
      { trackId: 1, courtX, action: { label } },
      { trackId: 2, courtX: 1 - courtX, action: { label: 'standing' } },
    ],
  })
  const run = {
    contactEvents: [touch('a', 10n, 0, 'serving'), touch('b', 90n, 1, 'serving')],
    contactEdits: [] as Parameters<typeof reviewedTouches>[0]['contactEdits'],
    contactTimeCorrections: [] as { keyPointId: string; frameIndex: bigint }[],
    contactActorCorrections: [] as { keyPointId: string; trackId: number | null }[],
    hitKinds: [] as { contactId: string; kind: string }[],
  }
  it('are those the model saw while nobody corrected them', () => {
    expect(reviewedTouches(run)).toMatchObject({ count: 2, first: { courtX: 0, isServe: true } })
  })
  it('leave out what a person deleted, and count what a person added', () => {
    const edit = { contactId: 'x', baseKeyPointId: 'a', frameIndex: 10n, deleted: true }
    expect(reviewedTouches({ ...run, contactEdits: [edit] })).toMatchObject({
      count: 1,
      first: { courtX: 1 },
    })
    const added = { contactId: 'y', baseKeyPointId: null, frameIndex: 5n, deleted: false }
    expect(reviewedTouches({ ...run, contactEvents: [], contactEdits: [added] })).toMatchObject({
      count: 1,
      first: { courtX: null, isServe: false },
    })
  })
  it('follow the corrected player, order and kind', () => {
    expect(
      reviewedTouches({ ...run, contactActorCorrections: [{ keyPointId: 'a', trackId: 2 }] }).first,
    ).toMatchObject({ courtX: 1 })
    expect(
      reviewedTouches({ ...run, contactTimeCorrections: [{ keyPointId: 'a', frameIndex: 95n }] })
        .first,
    ).toMatchObject({ courtX: 1 })
    expect(
      reviewedTouches({ ...run, hitKinds: [{ contactId: 'a', kind: 'receive' }] }).first,
    ).toMatchObject({ isServe: false, isReception: true })
  })
})
