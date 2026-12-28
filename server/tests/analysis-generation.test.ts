import type { PrismaClient } from '@volleyball-monitoring/db'
import { expect, it } from 'vitest'
import { isLegacyMatch } from '../src/services/analysis-generation.js'

const database = (builds: string[]) =>
  ({
    analysisRun: { groupBy: async () => builds.map(producerBuildId => ({ producerBuildId })) },
  }) as unknown as PrismaClient

const old = 'volleyball-multitask-v2-contact-0.9.0'
const original = 'volleyball-unified-v1-contact-0.9.0'
const latest = 'perframe-v2-contact-0.9.0'
it.each([
  { builds: [old], legacy: true },
  { builds: [old, original], legacy: false },
  { builds: [original], legacy: false },
  { builds: [latest], legacy: false },
  { builds: [old, latest], legacy: false },
  { builds: ['future-provider'], legacy: false },
  { builds: [], legacy: false },
])('legacy is $legacy with $builds', async ({ builds, legacy }) => {
  expect(await isLegacyMatch(database(builds), 'm')).toBe(legacy)
})
