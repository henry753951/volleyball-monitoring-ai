import type { PrismaClient } from '@volleyball-monitoring/db'
import { expect, it } from 'vitest'
import { isLegacyMatch } from '../src/services/analysis-generation.js'

const database = (builds: string[]) =>
  ({
    analysisRun: {
      findFirst: async ({ where }: { where: { producerBuildId?: { startsWith: string } } }) =>
        builds.find(build => build.startsWith(where.producerBuildId?.startsWith ?? '')) ?? null,
    },
  }) as unknown as PrismaClient

it('marks a match only when nothing of it was analysed by the current model', async () => {
  const old = 'volleyball-multitask-v2-contact-0.9.0'
  const current = 'volleyball-unified-v1-contact-0.9.0'
  expect(await isLegacyMatch(database([old]), 'm')).toBe(true)
  expect(await isLegacyMatch(database([old, current]), 'm')).toBe(false)
  expect(await isLegacyMatch(database([current]), 'm')).toBe(false)
  expect(await isLegacyMatch(database([]), 'm')).toBe(false)
})
