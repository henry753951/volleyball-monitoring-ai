import type { PrismaClient } from '@volleyball-monitoring/db'
import { describe, expect, it, vi } from 'vitest'
import { cleanOldResult } from '../src/roles/old-results-cleaner.js'

const now = new Date('2026-12-29T00:00:00Z')

function setup(found: { live?: number; run?: object | null }) {
  const database = {
    captureSession: { count: vi.fn(async () => found.live ?? 0) },
    analysisRun: { findFirst: vi.fn(async (_query: { where: object }) => found.run ?? null) },
    mediaAsset: {
      findMany: vi.fn(async () => [
        { id: 'data', bucket: 'results', objectKey: 'a/data.bin' },
        { id: 'pose', bucket: 'results', objectKey: 'a/pose.bin' },
      ]),
      updateMany: vi.fn(async () => ({ count: 2 })),
    },
  }
  const client = {
    removeObjects: vi.fn(async (_bucket: string, _keys: string[]) => []),
    listObjectsV2: vi.fn(async function* (_bucket: string, prefix: string) {
      if (prefix.startsWith('motion/v2/')) yield { name: `${prefix}x.bin.gz` }
    }),
  }
  const clean = () =>
    cleanOldResult(
      database as unknown as PrismaClient,
      { analysisBucket: 'results', client: client as never },
      now,
    )
  return { clean, client, database }
}

describe('results that a newer analysis replaced', () => {
  it('lose their files after a week, the motion too, and are marked', async () => {
    const { clean, client, database } = setup({
      run: { id: 'old', rawAnalysisDataAssetId: 'data' },
    })
    expect(await clean()).toBe(true)
    expect(database.analysisRun.findFirst.mock.calls[0]![0].where).toMatchObject({
      status: 'SUPERSEDED',
      supersededAt: { lt: new Date('2026-12-22T00:00:00Z') },
      projectedSubmissions: { none: { status: 'ACTIVE' } },
    })
    expect(client.removeObjects.mock.calls).toEqual([
      ['results', ['a/data.bin', 'a/pose.bin']],
      ['results', ['motion/v2/old/x.bin.gz']],
    ])
    expect(database.mediaAsset.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['data', 'pose', 'data'] } },
      data: { state: 'DELETED', deletedAt: now },
    })
  })

  it('stay while a match is live', async () => {
    const { clean, client } = setup({ live: 1, run: { id: 'old', rawAnalysisDataAssetId: 'data' } })
    expect(await clean()).toBe(false)
    expect(client.removeObjects).not.toHaveBeenCalled()
  })
})
