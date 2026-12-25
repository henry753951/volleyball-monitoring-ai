import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providerPublicBase } from '../src/realtime/provider-work-ws.js'
import {
  isProviderArtifactLink,
  providerArtifactPath,
} from '../src/services/provider-artifact-link.js'

describe('workers outside the cluster', () => {
  beforeEach(() => vi.stubEnv('MINIO_SECRET_KEY', 'secret'))
  afterEach(() => vi.unstubAllEnvs())
  const query = (path: string) =>
    Object.fromEntries(new URL(path, 'http://x').searchParams) as {
      expires: string
      signature: string
    }

  it('get a link that opens one input until it expires', () => {
    const link = query(providerArtifactPath('job', 'input', new Date(2_000)))
    expect(isProviderArtifactLink('job', 'input', link, 1_000)).toBe(true)
    expect(isProviderArtifactLink('job', 'input', link, 3_000)).toBe(false)
    expect(isProviderArtifactLink('job', 'other', link, 1_000)).toBe(false)
    expect(isProviderArtifactLink('job', 'input', { ...link, expires: '9000' }, 1_000)).toBe(false)
  })
  it('name the address they reach the site at', () => {
    expect(providerPublicBase('/ws')).toBeNull()
    expect(providerPublicBase('/ws?public_base=https%3A%2F%2Fsite.test%2Fx')).toBe(
      'https://site.test',
    )
    expect(() => providerPublicBase('/ws?public_base=file%3A%2F%2Fx')).toThrow()
  })
})
