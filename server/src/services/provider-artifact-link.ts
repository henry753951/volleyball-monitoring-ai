import { createHmac, timingSafeEqual } from 'node:crypto'

const signature = (jobId: string, artifactId: string, expires: string) => {
  const key = process.env.MINIO_SECRET_KEY
  if (!key) throw new Error('MinIO credentials are required')
  return createHmac('sha256', key)
    .update(`provider-artifact:${jobId}:${artifactId}:${expires}`)
    .digest('base64url')
}

/** A download link for one input of one job, for workers that cannot reach the storage. */
export function providerArtifactPath(jobId: string, artifactId: string, expiresAt: Date): string {
  const expires = String(expiresAt.getTime())
  const query = new URLSearchParams({ expires, signature: signature(jobId, artifactId, expires) })
  return `/api/v1/provider-jobs/${jobId}/artifacts/${artifactId}?${query}`
}

export function isProviderArtifactLink(
  jobId: string,
  artifactId: string,
  query: { expires?: string; signature?: string },
  now = Date.now(),
): boolean {
  if (!query.expires || !query.signature || !(Number(query.expires) > now)) return false
  const expected = Buffer.from(signature(jobId, artifactId, query.expires))
  const actual = Buffer.from(query.signature)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
