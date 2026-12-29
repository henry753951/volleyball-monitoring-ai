import { Readable } from 'node:stream'
import { UserRole } from '@volleyball-monitoring/db/client'
import Fastify from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { analysisMediaRoutesWithDependencies } from '../src/routes/analysis-media.js'

const { authenticate, findClip, getObject, getPartialObject, statObject } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  findClip: vi.fn(),
  getObject: vi.fn(),
  getPartialObject: vi.fn(),
  statObject: vi.fn(),
}))
vi.mock('@volleyball-monitoring/db', () => ({ db: { clipJob: { findFirst: findClip } } }))
vi.mock('../src/realtime/auth.js', () => ({
  authenticateDevelopmentAnnotationRequest: authenticate,
}))
vi.mock('minio', () => ({
  Client: class {
    getObject = getObject
    getPartialObject = getPartialObject
    statObject = statObject
  },
}))
const id = 'cbef46f4-bfb0-4d51-8560-45b4653d16ce'
const url = `/api/v1/analysis/rallies/${id}/clip?clipJobId=${id}`

describe('the film of a rally for a phone', () => {
  const app = Fastify()
  beforeAll(async () => {
    vi.stubEnv('MINIO_ACCESS_KEY', 'test')
    vi.stubEnv('MINIO_SECRET_KEY', 'test')
    await app.register(analysisMediaRoutesWithDependencies({ timingManifestReader: vi.fn() }))
  })
  afterAll(async () => {
    await app.close()
    vi.unstubAllEnvs()
  })
  beforeEach(() => {
    vi.resetAllMocks()
    authenticate.mockResolvedValue({ role: UserRole.COACH, userId: 'member' })
    findClip.mockResolvedValue({
      clipAsset: {
        bucket: 'rally-media',
        objectKey: 'clips/a/b.mp4',
        contentType: 'video/mp4',
        byteLength: 1000n,
        sha256: 'ab',
      },
    })
    getObject.mockImplementation(async () => Readable.from(['x'.repeat(1000)]))
    getPartialObject.mockImplementation(async () => Readable.from(['x'.repeat(10)]))
  })
  it('sends the small one, also in parts', async () => {
    statObject.mockResolvedValue({ size: 250 })
    const part = await app.inject({ url: `${url}&size=small`, headers: { range: 'bytes=0-9' } })
    expect(part.headers['content-range']).toBe('bytes 0-9/250')
    expect(getPartialObject).toHaveBeenCalledWith('rally-media', 'clips/a/b.small.mp4', 0, 10)
    expect(part.headers['cache-control']).toContain('immutable')
    expect(part.headers.etag).toBe('"ab-small"')
  })
  it('sends the clip itself until there is a small one, and has it asked for again', async () => {
    statObject.mockRejectedValue({ code: 'NotFound' })
    const whole = await app.inject({ url: `${url}&size=small` })
    expect(whole.headers['content-length']).toBe('1000')
    expect(whole.headers['cache-control']).toBe('private, no-cache')
    expect(getObject).toHaveBeenCalledWith('rally-media', 'clips/a/b.mp4')
  })
  it('starts again when the film under the address has changed since the first part', async () => {
    statObject.mockResolvedValue({ size: 250 })
    const headers = { range: 'bytes=100-', 'if-range': '"ab"' }
    const answer = await app.inject({ url: `${url}&size=small`, headers })
    expect(answer.statusCode).toBe(200)
    expect(answer.headers['content-length']).toBe('250')
    headers['if-range'] = '"ab-small"'
    expect((await app.inject({ url: `${url}&size=small`, headers })).statusCode).toBe(206)
  })
  it('does not even look for it when the clip itself was asked for', async () => {
    await app.inject({ url })
    expect(statObject).not.toHaveBeenCalled()
  })
})
