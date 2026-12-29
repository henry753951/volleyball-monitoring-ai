import {
  activeWork,
  type AiWorkerSnapshot,
  type ProviderWorkSnapshot,
} from '~/lib/match/operationsMonitor'

/** A computer that helps to compute. One computer may be connected more than once. */
export interface Machine {
  name: string
  online: boolean
  doing: number
  /** How many things it does at the same time. */
  slots: number
  /** What it works on, in words. */
  tasks: string[]
  lastSeenAt: string
  /** The old connections that may be forgotten; empty while one of them is in use. */
  removable: string[]
}

const TASKS: Record<string, string> = {
  ANALYSIS: '分析擊球',
  IDENTITY_PREVIEW_GENERATION: '準備球員照片',
  PERSON_POSE_EVIDENCE_REBUILD: '看球員動作',
  RALLY_SCAN: '找每一球',
  REID_ASSOCIATION: '認球員',
  REID_FEATURE_EXTRACTION: '認球員',
}
export const taskName = (kind: string) => TASKS[kind.toUpperCase()] ?? '其他工作'

/** The name that was given to the computer, without what the programs add to it. */
export function machineName(instanceKey: string) {
  return (
    instanceKey
      .replace(/^v\d+:/, '')
      .replace(/^analysis-worker-/, '')
      .replace(/-helpers?$/, '')
      .replace(/-gpu0$/, '') || instanceKey
  )
}

export function machinesOf(
  workers: readonly AiWorkerSnapshot[],
  work: readonly ProviderWorkSnapshot[],
): Machine[] {
  const running = work.filter(item => item.status.toUpperCase() === 'RUNNING')
  return [...Map.groupBy(workers, worker => machineName(worker.instanceKey))]
    .map(([name, all]) => {
      const online = all.filter(worker => worker.status === 'online')
      const keys = new Set(all.map(worker => worker.instanceKey))
      return {
        name,
        online: online.length > 0,
        doing: online.reduce((sum, worker) => sum + worker.activeJobs, 0),
        slots: online.reduce((sum, worker) => sum + worker.maxConcurrency, 0),
        tasks: [
          ...new Set(
            running
              .filter(item => item.workerInstanceKey && keys.has(item.workerInstanceKey))
              .map(item => taskName(item.workKind)),
          ),
        ],
        lastSeenAt: all
          .map(worker => worker.lastSeenAt)
          .toSorted()
          .at(-1)!,
        removable:
          online.length || !all.every(worker => worker.canDelete)
            ? []
            : all.map(worker => worker.id),
      }
    })
    .toSorted(
      (left, right) =>
        Number(right.online) - Number(left.online) || left.name.localeCompare(right.name),
    )
}

export interface Queue {
  key: string
  matchId: string | null
  title: string
  task: string
  running: number
  waiting: number
  /** Of what runs, 0 to 1. */
  share: number | null
}

/** What is worked on and what waits, one line for a match and a kind of work. */
export function queuesOf(work: readonly ProviderWorkSnapshot[]): Queue[] {
  const groups = Map.groupBy(
    activeWork(work),
    item => `${item.matchId ?? ''}|${taskName(item.workKind)}`,
  )
  return [...groups]
    .map(([key, items]) => {
      const running = items.filter(item => item.status.toUpperCase() === 'RUNNING')
      const known = running.flatMap(item => (item.progress === null ? [] : [item.progress]))
      return {
        key,
        matchId: items[0]!.matchId,
        title: items[0]!.matchTitle ?? '',
        task: taskName(items[0]!.workKind),
        running: running.length,
        waiting: items.length - running.length,
        share: known.length ? known.reduce((sum, part) => sum + part, 0) / known.length : null,
      }
    })
    .toSorted((left, right) => right.running - left.running)
}

export interface Fault {
  key: string
  matchId: string | null
  title: string
  task: string
  at: string
  count: number
  /** The rallies that can be asked for once more. */
  rallyIds: string[]
}

/** What failed and was not done again since, one line for a match and a kind of work. */
export function faultsOf(work: readonly ProviderWorkSnapshot[]): Fault[] {
  const newest = new Map<string, ProviderWorkSnapshot>()
  for (const item of work) {
    // Without a rally every job stands for itself.
    const key = `${item.rallyId ?? item.id}|${item.workKind}`
    const known = newest.get(key)
    if (!known || known.createdAt < item.createdAt) newest.set(key, item)
  }
  const failed = [...newest.values()].filter(item => item.status.toUpperCase() === 'FAILED')
  return [...Map.groupBy(failed, item => `${item.matchId ?? ''}|${item.workKind}`)].map(
    ([key, items]) => ({
      key,
      matchId: items[0]!.matchId,
      title: items[0]!.matchTitle ?? '',
      task: taskName(items[0]!.workKind),
      at: items
        .map(item => item.updatedAt)
        .toSorted()
        .at(-1)!,
      count: items.length,
      rallyIds:
        items[0]!.workKind.toUpperCase() === 'ANALYSIS'
          ? items.flatMap(item => (item.rallyId ? [item.rallyId] : []))
          : [],
    }),
  )
}
