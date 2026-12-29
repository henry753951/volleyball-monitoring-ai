import { expect, it } from 'vitest'
import type { AiWorkerSnapshot, ProviderWorkSnapshot } from '~/lib/match/operationsMonitor'
import { faultsOf, machineName, machinesOf, queuesOf } from './machines'

const worker = (instanceKey: string, part: Partial<AiWorkerSnapshot> = {}) =>
  ({
    id: instanceKey,
    instanceKey,
    status: 'online',
    activeJobs: 1,
    maxConcurrency: 2,
    lastSeenAt: '2026-12-25T10:00:00Z',
    canDelete: false,
    ...part,
  }) as AiWorkerSnapshot
const work = (id: string, part: Partial<ProviderWorkSnapshot> = {}): ProviderWorkSnapshot => ({
  id,
  workKind: 'ANALYSIS',
  matchId: 'm',
  matchTitle: '決賽',
  rallyId: id,
  status: 'RUNNING',
  progress: null,
  stage: null,
  workerInstanceKey: null,
  createdAt: '2026-12-25T10:00:00Z',
  updatedAt: '2026-12-25T10:00:00Z',
  ...part,
})

it('calls a computer by the name it was given', () => {
  expect(machineName('v2:analysis-worker-rtx3090-helpers')).toBe('rtx3090')
  expect(machineName('gym-pc-gpu0')).toBe('gym-pc')
  expect(machineName('gym-pc-gpu1')).toBe('gym-pc-gpu1')
})

it('shows two connections of one computer as one', () => {
  const [one, two] = machinesOf(
    [
      worker('old', { status: 'offline', canDelete: true }),
      worker('v2:analysis-worker-rtx3090'),
      worker('v2:analysis-worker-rtx3090-helpers', { maxConcurrency: 4 }),
    ],
    [work('a', { workerInstanceKey: 'v2:analysis-worker-rtx3090' })],
  )
  expect(one).toMatchObject({
    name: 'rtx3090',
    online: true,
    doing: 2,
    slots: 6,
    tasks: ['分析擊球'],
    removable: [],
  })
  expect(two).toMatchObject({ name: 'old', online: false, doing: 0, removable: ['old'] })
})

it('puts the queue together by match and kind of work', () => {
  expect(
    queuesOf([
      work('a', { progress: 0.2 }),
      work('b', { progress: 0.6 }),
      work('c', { status: 'QUEUED' }),
      work('d', { status: 'COMPLETED' }),
    ]),
  ).toEqual([expect.objectContaining({ running: 2, waiting: 1, share: 0.4, task: '分析擊球' })])
})

it('forgets a failure that was done again, and offers a retry only for the analysis', () => {
  const faults = faultsOf([
    work('a', { status: 'FAILED' }),
    work('a2', { rallyId: 'a', status: 'COMPLETED', createdAt: '2026-12-25T11:00:00Z' }),
    work('b', { status: 'FAILED' }),
    work('c', { status: 'FAILED', workKind: 'REID_ASSOCIATION' }),
  ])
  expect(faults.map(fault => [fault.task, fault.count, fault.rallyIds])).toEqual([
    ['分析擊球', 1, ['b']],
    ['認球員', 1, []],
  ])
})
