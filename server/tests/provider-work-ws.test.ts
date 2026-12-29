import type { ProviderWorkCapability } from '@volleyball-monitoring/contracts'
import type { PrismaClient } from '@volleyball-monitoring/db'
import { JobStatus } from '@volleyball-monitoring/db/client'
import { describe, expect, it, vi } from 'vitest'
import {
  givenBack,
  providerCapabilityMatchesJob,
  providerDatabaseWorkKinds,
  providerMatchScope,
  providerMatchScopeWhere,
  providerStorageEndpoint,
  heldWorkNews,
  recoverExpiredProviderJobs,
  updateDelivery,
} from '../src/realtime/provider-work-ws.js'

const capability: ProviderWorkCapability = {
  work_kind: 'ANALYSIS',
  request_schema_versions: ['1.0.0'],
  result_schema_versions: ['1.0.0'],
  accepted_input_artifact_kinds: ['CANONICAL_CLIP'],
  produced_artifact_kinds: ['ANALYSIS_DATA'],
  model_recipe_namespaces: ['analysis/base-every-frame-pose-v1'],
  hardware: { accelerator: 'CUDA' },
  max_concurrency: 1,
}

describe('Provider Work v2 scheduling', () => {
  it('leaves a job alone that ended before the worker was heard', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 })
    const database = { providerJob: { updateMany } } as unknown as PrismaClient
    const delivery = { id: 'job', deliveryId: 'delivery', providerInstanceId: 'worker' }
    expect(await updateDelivery(database, delivery, { status: JobStatus.RUNNING })).toBe(false)
    expect(updateMany).toHaveBeenCalledWith({
      where: { ...delivery, status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] } },
      data: { status: JobStatus.RUNNING },
    })
  })

  it('limits candidate queries to the work kinds declared by the provider', () => {
    expect(
      providerDatabaseWorkKinds({
        schema_version: '3.0.0',
        provider_name: 'analysis-only',
        provider_build_id: 'analysis-only/test',
        work_capabilities: [capability, { ...capability }],
      }),
    ).toEqual(['ANALYSIS'])
  })

  it('keeps feature extraction schedulable when every preview slot is busy', () => {
    const worker = {
      schema_version: '3.0.0' as const,
      provider_name: 'helpers',
      provider_build_id: 'helpers/test',
      work_capabilities: [
        { ...capability, work_kind: 'IDENTITY_PREVIEW_GENERATION' as const, max_concurrency: 2 },
        { ...capability, work_kind: 'REID_FEATURE_EXTRACTION' as const },
      ],
    }
    expect(
      providerDatabaseWorkKinds(worker, new Map([['IDENTITY_PREVIEW_GENERATION', 2]])),
    ).toEqual(['REID_FEATURE_EXTRACTION'])
    expect(
      providerDatabaseWorkKinds(
        worker,
        new Map([
          ['IDENTITY_PREVIEW_GENERATION', 1],
          ['REID_FEATURE_EXTRACTION', 1],
        ]),
      ),
    ).toEqual(['IDENTITY_PREVIEW_GENERATION'])
    expect(
      providerDatabaseWorkKinds(
        worker,
        new Map([
          ['IDENTITY_PREVIEW_GENERATION', 2],
          ['REID_FEATURE_EXTRACTION', 1],
        ]),
      ),
    ).toEqual([])
  })

  it('scopes an opt-in provider connection to one match', () => {
    const matchId = '1322399f-91fa-42c8-92b2-683067101f3b'
    expect(providerMatchScope(`/api/v2/ai/providers/ws?match_id=${matchId}`)).toBe(matchId)
    expect(providerMatchScopeWhere(matchId)).toEqual({
      requestPayload: { path: ['match_id'], equals: matchId },
    })
    expect(providerMatchScope('/api/v2/ai/providers/ws')).toBeNull()
    expect(providerMatchScopeWhere(null)).toEqual({})
    expect(() => providerMatchScope('/api/v2/ai/providers/ws?match_id=not-a-uuid')).toThrow(
      'Provider match_id scope must be a UUID',
    )
  })

  it('uses the provider-reachable endpoint before the browser-facing public endpoint', () => {
    expect(
      providerStorageEndpoint({
        MINIO_PROVIDER_ENDPOINT: 'http://minio-provider:9000',
        MINIO_ENDPOINT: 'http://minio:9000',
        MINIO_PUBLIC_ENDPOINT: 'https://storage.example.test',
      }),
    ).toBe('http://minio-provider:9000')
    expect(
      providerStorageEndpoint({
        MINIO_ENDPOINT: 'http://minio:9000',
        MINIO_PUBLIC_ENDPOINT: 'https://storage.example.test',
      }),
    ).toBe('http://minio:9000')
    expect(providerStorageEndpoint({ MINIO_PUBLIC_ENDPOINT: 'https://storage.example.test' })).toBe(
      'https://storage.example.test',
    )
  })

  it('requires every required input artifact to be supported', () => {
    expect(
      providerCapabilityMatchesJob(capability, {
        requestSchemaVersion: '1.0.0',
        resultSchemaVersion: '1.0.0',
        artifacts: [
          { direction: 'INPUT', artifactKind: 'CANONICAL_CLIP', required: true },
          { direction: 'INPUT', artifactKind: 'OPTIONAL_DEBUG', required: false },
        ],
      }),
    ).toBe(true)
    expect(
      providerCapabilityMatchesJob(capability, {
        requestSchemaVersion: '1.0.0',
        resultSchemaVersion: '1.0.0',
        artifacts: [{ direction: 'INPUT', artifactKind: 'REID_BANK_SNAPSHOT', required: true }],
      }),
    ).toBe(false)
  })

  it('asks only for the work an engine holds and forgets what is over', async () => {
    const row = (id: string, status: string, cancelRequestedAt: Date | null = null) => ({
      id,
      status,
      cancelRequestedAt,
      workKind: 'ANALYSIS',
      deliveryId: `delivery-${id}`,
      completedAt: new Date('2026-08-15T12:00:00.000Z'),
      updatedAt: new Date('2026-08-15T12:00:00.000Z'),
    })
    const open = [
      row('running', JobStatus.RUNNING),
      row('stopping', JobStatus.RUNNING, new Date('2026-08-15T12:00:00.000Z')),
    ]
    const findMany = vi
      .fn()
      .mockResolvedValue([
        ...open,
        row('done', JobStatus.COMPLETED),
        row('failed', JobStatus.FAILED),
        row('cancelled', JobStatus.CANCELLED),
      ])
    const database = { providerJob: { findMany } } as unknown as PrismaClient
    const held = new Set(['running', 'stopping', 'done', 'failed', 'cancelled', 'taken back'])
    const abortSent = new Set<string>()

    expect(await heldWorkNews(database, 'engine', held, abortSent)).toMatchObject([
      { type: 'abort_job', provider_job_id: 'stopping' },
      { type: 'job_committed', provider_job_id: 'done' },
      { type: 'abort_job', provider_job_id: 'cancelled' },
    ])
    expect(findMany.mock.calls[0]?.[0].where.id.in).toHaveLength(6)
    expect([...held]).toEqual(['running', 'stopping'])

    findMany.mockResolvedValue(open)
    expect(await heldWorkNews(database, 'engine', held, abortSent)).toEqual([])
    held.clear()
    await heldWorkNews(database, 'engine', held, abortSent)
    expect(findMany).toHaveBeenCalledTimes(2)
  })

  it('requeues an expired lease but terminalizes an exhausted execution', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const database = {
      providerJob: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'retry', attemptCount: 1, maxAttempts: 3, status: JobStatus.RUNNING },
          { id: 'exhausted', attemptCount: 3, maxAttempts: 3, status: JobStatus.QUEUED },
        ]),
        updateMany,
        findUnique: vi.fn(async ({ where }) => ({
          status: where.id === 'exhausted' ? JobStatus.FAILED : JobStatus.QUEUED,
        })),
      },
      aiJob: {
        findFirst: vi.fn().mockResolvedValue({ id: 'ai', submissionId: 'submission' }),
        update: vi.fn(),
      },
      rally: { updateMany: vi.fn() },
      $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(database),
    } as unknown as PrismaClient
    const now = new Date('2026-08-15T12:00:00.000Z')

    await recoverExpiredProviderJobs(database, now)

    expect(updateMany).toHaveBeenCalledTimes(2)
    expect(updateMany.mock.calls[0]?.[0].data).toMatchObject({
      status: JobStatus.QUEUED,
      providerInstanceId: null,
      deliveryId: null,
      stage: 'worker_lease_expired',
    })
    expect(updateMany.mock.calls[1]?.[0].data).toMatchObject({
      status: JobStatus.FAILED,
      errorCode: 'PROVIDER_EXECUTION_LEASE_EXHAUSTED',
      completedAt: now,
    })
    // The rally that waited for it can be tried again, and only that one.
    expect(database.rally.updateMany).toHaveBeenCalledTimes(1)
    expect(database.rally.updateMany).toHaveBeenCalledWith({
      where: { activeSubmissionId: 'submission', voidedAt: null },
      data: { processingStatus: 'FAILED' },
    })
  })

  it('does not count it against a job that the engine was still busy', () => {
    const now = new Date('2026-12-28T20:00:00.000Z')
    const busy = {
      type: 'job_rejected',
      code: 'WORKER_AT_CAPACITY',
      message: 'full',
      retryable: true,
    }
    expect(givenBack(busy, { attemptCount: 5, maxAttempts: 5 }, now)).toMatchObject({
      status: JobStatus.QUEUED,
      attemptCount: 4,
      availableAt: new Date('2026-12-28T20:00:02.000Z'),
    })
    const broken = { ...busy, type: 'job_failed', code: 'PROVIDER_WORK_FAILED' }
    expect(givenBack(broken, { attemptCount: 5, maxAttempts: 5 }, now)).toMatchObject({
      status: JobStatus.FAILED,
      completedAt: now,
    })
    // A piece of film that is not in the storage yet needs a moment, not five tries at once.
    expect(givenBack(broken, { attemptCount: 3, maxAttempts: 5 }, now)).toMatchObject({
      status: JobStatus.QUEUED,
      availableAt: new Date('2026-12-28T20:00:08.000Z'),
    })
  })
})
