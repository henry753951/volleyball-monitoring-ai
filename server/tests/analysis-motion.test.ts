import { Readable } from 'node:stream'
import { gunzipSync, gzipSync } from 'node:zlib'
import { JobStatus, UserRole } from '@volleyball-monitoring/db/client'
import Fastify from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerResponseCompression } from '../src/http/response-compression.js'
import { analysisMediaRoutesWithDependencies } from '../src/routes/analysis-media.js'

const { authenticate, findRun, getObject } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  findRun: vi.fn(),
  getObject: vi.fn(),
}))
vi.mock('@volleyball-monitoring/db', () => ({
  db: { analysisRun: { findFirst: findRun } },
}))
vi.mock('../src/realtime/auth.js', () => ({
  authenticateDevelopmentAnnotationRequest: authenticate,
}))
vi.mock('minio', () => ({
  Client: class {
    getObject = getObject
  },
}))

const id = 'cbef46f4-bfb0-4d51-8560-45b4653d16ce'
const hash = 'ac'.repeat(32)
const url = `/api/v1/analysis-runs/${id}/motion`
const payload = JSON.stringify({ frames: Array.from({ length: 400 }, (_, i) => [i, i * 2]) })
const packed = gzipSync(payload)

describe('optional analysis motion media', () => {
  const app = Fastify()

  beforeAll(async () => {
    vi.stubEnv('MINIO_ACCESS_KEY', 'test')
    vi.stubEnv('MINIO_SECRET_KEY', 'test')
    vi.stubEnv('MINIO_ANALYSIS_BUCKET', undefined)
    await registerResponseCompression(app)
    await app.register(analysisMediaRoutesWithDependencies({ timingManifestReader: vi.fn() }))
  })
  afterAll(async () => {
    await app.close()
    vi.unstubAllEnvs()
  })
  beforeEach(() => {
    vi.resetAllMocks()
    authenticate.mockResolvedValue({ role: UserRole.COACH, userId: 'member' })
    findRun.mockResolvedValue({ id, inputClipSha256: hash, createdAt: new Date(0) })
    getObject.mockImplementation(async () => Readable.from([packed]))
  })

  it('keeps larger segmentation media separate from pose data', async () => {
    expect((await app.inject(url + '?layer=segments')).statusCode).toBe(200)
    expect(getObject).toHaveBeenCalledWith(
      'analysis-artifacts',
      `segments/v1/${id}/${hash}.json.gz`,
    )
  })

  it('sends the small form when there is one, and else the long one', async () => {
    const small = await app.inject({
      url: url + '?format=pack',
      headers: { 'accept-encoding': 'gzip' },
    })
    expect(small.headers['content-type']).toContain('octet-stream')
    expect(getObject).toHaveBeenLastCalledWith(
      'analysis-artifacts',
      `motion/v2/${id}/${hash}.bin.gz`,
    )
    getObject.mockRejectedValueOnce({ code: 'NoSuchKey' })
    const long = await app.inject({
      url: url + '?format=pack',
      headers: { 'accept-encoding': 'gzip' },
    })
    expect(long.headers['content-type']).toContain('application/json')
    expect(getObject).toHaveBeenLastCalledWith(
      'analysis-artifacts',
      `motion/v1/${id}/${hash}.json.gz`,
    )
  })

  it('sends nothing again to whoever has the same data already', async () => {
    getObject.mockImplementation(async () =>
      Object.assign(Readable.from([packed]), { headers: { etag: '"abc"' } }),
    )
    const first = await app.inject({ url, headers: { 'accept-encoding': 'gzip' } })
    expect(first.headers).toMatchObject({ etag: 'W/"abc"', 'cache-control': 'private, no-cache' })
    const again = await app.inject({ url, headers: { 'if-none-match': 'W/"abc"' } })
    expect(again.statusCode).toBe(304)
    expect(again.body).toBe('')
    const other = await app.inject({ url, headers: { 'if-none-match': 'W/"old"' } })
    expect(other.statusCode).toBe(200)
  })

  it('requires a session before reading database or storage', async () => {
    authenticate.mockResolvedValue(null)
    expect((await app.inject(url)).statusCode).toBe(401)
    expect(findRun).not.toHaveBeenCalled()
    expect(getObject).not.toHaveBeenCalled()
  })

  it('only matches completed runs on non-voided rallies in the user’s matches', async () => {
    findRun.mockResolvedValue(null)
    const response = await app.inject(url)
    expect(response.statusCode).toBe(404)
    expect(response.json()).toEqual({ code: 'NOT_FOUND' })
    expect(response.headers['retry-after']).toBeUndefined()
    expect(findRun).toHaveBeenCalledWith({
      where: {
        id,
        status: JobStatus.COMPLETED,
        submission: {
          rally: { voidedAt: null, match: { members: { some: { userId: 'member' } } } },
        },
      },
      select: { id: true, inputClipSha256: true, createdAt: true },
    })
    expect(getObject).not.toHaveBeenCalled()
  })

  it('rejects invalid run IDs and malformed stored hashes before opening media', async () => {
    expect((await app.inject(url.replace(id, 'not-a-run'))).statusCode).toBe(404)
    expect(findRun).not.toHaveBeenCalled()
    findRun.mockResolvedValue({ id, inputClipSha256: '../wrong' })
    expect((await app.inject(url)).statusCode).toBe(404)
    expect(getObject).not.toHaveBeenCalled()
  })

  it('streams exactly one gzip layer for a browser, ignoring client-supplied storage paths', async () => {
    const response = await app.inject({
      url: url + '?bucket=other&key=unexpected&sha256=invalid',
      headers: { 'accept-encoding': 'br, gzip, deflate' },
    })
    expect(response.statusCode).toBe(200)
    expect(getObject).toHaveBeenCalledWith('analysis-artifacts', `motion/v1/${id}/${hash}.json.gz`)
    expect(response.headers['content-type']).toMatch(/^application\/json/)
    expect(response.headers['content-encoding']).toBe('gzip')
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect(response.headers.vary).toContain('accept-encoding')
    expect(response.rawPayload).toEqual(packed)
    expect(gunzipSync(response.rawPayload).toString()).toBe(payload)
  })

  it('returns uncompressed JSON if gzip is refused and keeps the rally filter for admins', async () => {
    authenticate.mockResolvedValue({ role: UserRole.ADMIN, userId: 'admin' })
    const response = await app.inject({ url, headers: { 'accept-encoding': 'gzip;q=0, identity' } })
    expect(response.statusCode).toBe(200)
    expect(findRun.mock.calls[0]?.[0].where.submission.rally).toEqual({ voidedAt: null })
    expect(response.headers['content-encoding']).toBeUndefined()
    expect(response.body).toBe(payload)
  })

  it.each(['', '?layer=segments'])(
    'allows a short retry window for missing media %s',
    async query => {
      findRun.mockResolvedValue({
        id,
        inputClipSha256: hash,
        createdAt: new Date(Date.now() - 10_000),
      })
      getObject.mockRejectedValueOnce({ code: 'NoSuchKey' })
      const missing = await app.inject(url + query)
      expect(missing.statusCode).toBe(404)
      expect(missing.json()).toEqual({ code: 'NOT_FOUND' })
      expect(missing.headers['cache-control']).toBe('private, no-store')
      expect(missing.headers['retry-after']).toBe('4')
      const ready = await app.inject(url + query)
      expect(ready.statusCode).toBe(200)
      expect(ready.headers['retry-after']).toBeUndefined()
    },
  )

  it('keeps expired runs and other storage errors out of the retry window', async () => {
    findRun.mockResolvedValueOnce({
      id,
      inputClipSha256: hash,
      createdAt: new Date(Date.now() - 90_000),
    })
    getObject.mockRejectedValueOnce({ code: 'NotFound' })
    expect((await app.inject(url)).headers['retry-after']).toBeUndefined()
    findRun.mockResolvedValueOnce({ id, inputClipSha256: hash, createdAt: new Date() })
    getObject.mockRejectedValueOnce({ code: 'AccessDenied' })
    const unavailable = await app.inject(url)
    expect(unavailable.statusCode).toBe(503)
    expect(unavailable.headers['retry-after']).toBeUndefined()
  })

  it.each([
    ['NoSuchKey', 404, 'NOT_FOUND'],
    ['NoSuchObject', 404, 'NOT_FOUND'],
    ['NotFound', 404, 'NOT_FOUND'],
    ['AccessDenied', 503, 'MEDIA_UNAVAILABLE'],
  ])('redacts storage errors for %s', async (code, status, publicCode) => {
    getObject.mockRejectedValue(Object.assign(new Error('private storage details'), { code }))
    const response = await app.inject(url)
    expect(response.statusCode).toBe(status)
    expect(response.json()).toEqual({ code: publicCode })
    expect(response.headers['retry-after']).toBeUndefined()
  })
})
