import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createEnvelope,
  sourceOrderFromCandidate,
  type MediaIngestEnvelope,
} from '../src/media/indexer-runtime.js'
import {
  recoverCapturePieces,
  takeInPiece,
  type GivenUpPiece,
  type PieceLedger,
} from '../src/media/piece-recovery.js'

const captureSessionId = '00000000-0000-4000-8000-000000000001'
const ingestPath = 'local_mp4-match'
const names = ['16-59-22-240000', '17-00-22-735000', '17-01-23-212000', '17-02-23-689000']
const timeout = { code: 'TIMEOUT', name: 'Error', message: 'timeout' }
const temporaryPaths: string[] = []

afterEach(async () => {
  await Promise.all(
    temporaryPaths.splice(0).map(path => rm(path, { force: true, recursive: true })),
  )
})

type State = 'created' | 'retry' | 'active' | 'completed' | 'cancelled' | 'failed'
type FakeJob = {
  id: string
  state: State
  retryCount: number
  output: unknown
  startAfter: Date
}

/** The queue as pg-boss keeps it: jobs run in the order in which they were created. */
class FakeBoss {
  jobs: FakeJob[] = []
  add(id: string, state: State, output: unknown = null, retryCount = 0) {
    this.jobs.push({ id, state, output, retryCount, startAfter: new Date(0) })
  }
  async findJobs() {
    return this.jobs.map(job => ({ ...job })) as never
  }
  async deleteJob(_name: string, id: string | string[]) {
    this.jobs = this.jobs.filter(job => job.id !== id)
    return {} as never
  }
  async resume(_name: string, id: string | string[]) {
    for (const job of this.jobs)
      if (job.id === id && job.state === 'cancelled') job.state = 'created'
    return {} as never
  }
  async retry(_name: string, id: string | string[]) {
    for (const job of this.jobs) if (job.id === id && job.state === 'failed') job.state = 'retry'
    return {} as never
  }
  /** A job that exists swallows a second one with the same id. */
  send = async (piece: MediaIngestEnvelope) => {
    if (this.jobs.some(job => job.id === piece.epochCandidateId)) return null
    this.add(piece.epochCandidateId, 'created')
    return piece.epochCandidateId
  }
}

async function film(ageMs = 3_600_000) {
  const spoolRoot = await mkdtemp(join(tmpdir(), 'volleyball-recovery-'))
  temporaryPaths.push(spoolRoot)
  await mkdir(join(spoolRoot, ingestPath))
  const pieces: MediaIngestEnvelope[] = []
  const writtenAt = new Date(Date.now() - ageMs)
  for (const name of names) {
    const candidate = `${ingestPath}/2026-12-25_${name}.mp4`
    await writeFile(join(spoolRoot, candidate), 'piece')
    await utimes(join(spoolRoot, candidate), writtenAt, writtenAt)
    pieces.push(
      createEnvelope({
        schemaVersion: '1.0.0',
        jobType: 'media.ingest.finalized.v1',
        captureSessionId,
        candidate,
        sourceOrder: sourceOrderFromCandidate(candidate),
        sourceRestart: false,
        timestampDiscontinuity: false,
        explicitGapBeforeUs: null,
      }),
    )
  }
  const ready = new Set<string>()
  const reserved = new Set<string>()
  const failures = new Map<string, string>()
  const ledger: PieceLedger = {
    unfinishedCaptures: async () => [{ captureSessionId, ingestPath }],
    takenIn: async () => ({ ready: new Set(ready), reserved: new Set(reserved) }),
    givenUp: async () => new Map(failures),
    giveUp: async (piece: GivenUpPiece) => {
      failures.set(piece.sourceJobId, piece.code)
    },
    forgetFailures: async ids => {
      for (const id of ids) failures.delete(id)
    },
  }
  const boss = new FakeBoss()
  const ids = pieces.map(piece => piece.epochCandidateId)
  const recover = (workerStarting: boolean) =>
    recoverCapturePieces(
      boss,
      boss.send,
      ledger,
      spoolRoot,
      { captureSessionId, ingestPath },
      { workerStarting },
    )
  const queue = () => boss.jobs.map(job => [ids.indexOf(job.id) + 1, job.state])
  return { boss, failures, ids, ledger, pieces, queue, ready, recover, reserved, spoolRoot }
}

describe('recovery of the pieces of an unfinished film', () => {
  it('starts a film again whose first piece timed out and whose others were cancelled', async () => {
    const { boss, failures, ids, queue, recover } = await film()
    boss.add(ids[0]!, 'failed', timeout, 5)
    for (const id of ids.slice(1)) boss.add(id, 'cancelled')

    await recover(true)

    expect(queue()).toEqual([
      [1, 'created'],
      [2, 'created'],
      [3, 'created'],
      [4, 'created'],
    ])
    expect(boss.jobs[0]!.retryCount).toBe(0)
    expect(failures.size).toBe(0)
  })

  it('lets a new worker read the last piece again that the old one gave up', async () => {
    const { boss, failures, ids, queue, ready, recover } = await film()
    for (const id of ids.slice(0, 3)) {
      ready.add(id)
      boss.add(id, 'completed')
    }
    boss.add(ids[3]!, 'failed', { code: 'PERMANENT_FAILURE' }, 5)
    failures.set(ids[3]!, 'INVALID_SAMPLE_TIMING')

    await recover(true)

    expect(failures.size).toBe(0)
    expect(queue().at(-1)).toEqual([4, 'created'])
    expect(boss.jobs).toHaveLength(4)
  })

  it('leaves the gap alone once a later piece has been taken in', async () => {
    const { boss, failures, ids, queue, ready, recover, reserved } = await film()
    ready.add(ids[0]!)
    failures.set(ids[1]!, 'INVALID_SAMPLE_TIMING')
    reserved.add(ids[2]!)
    boss.add(ids[2]!, 'active')
    boss.add(ids[3]!, 'created')

    await expect(recover(true)).resolves.toBe(0)

    expect([...failures.keys()]).toEqual([ids[1]])
    expect(queue()).toEqual([
      [3, 'active'],
      [4, 'created'],
    ])
  })

  it('queues a lost piece from the spool ahead of the later ones', async () => {
    const { boss, ids, queue, ready, recover } = await film()
    ready.add(ids[0]!)
    boss.add(ids[0]!, 'completed')
    boss.add(ids[2]!, 'created')

    await expect(recover(false)).resolves.toBe(3)

    expect(queue()).toEqual([
      [1, 'completed'],
      [2, 'created'],
      [3, 'created'],
      [4, 'created'],
    ])
  })

  it('does not touch a file that may still be growing, not even when the worker starts', async () => {
    const { queue, recover } = await film(5_000)
    await expect(recover(true)).resolves.toBe(0)
    await expect(recover(false)).resolves.toBe(0)
    expect(queue()).toEqual([])
  })

  it('tries a piece again after an outage and removes the failed job of a settled one', async () => {
    const { boss, failures, ids, queue, recover } = await film()
    boss.add(ids[0]!, 'failed', { code: 'PERMANENT_FAILURE' }, 5)
    failures.set(ids[0]!, 'NO_VIDEO_SAMPLES')
    boss.add(ids[1]!, 'failed', { code: 'UPLOAD_FAILED', name: 'MinioObjectStoreError' }, 40)
    boss.add(ids[2]!, 'created')
    boss.add(ids[3]!, 'created')

    await recover(false)

    expect(queue()).toEqual([
      [2, 'retry'],
      [3, 'created'],
      [4, 'created'],
    ])
    expect(failures.size).toBe(1)
  })

  it('keeps the later pieces held back while an earlier one waits for its next try', async () => {
    const { boss, ids, queue, recover } = await film()
    boss.add(ids[0]!, 'retry')
    for (const id of ids.slice(1)) boss.add(id, 'cancelled')
    boss.jobs[0]!.startAfter = new Date(Date.now() + 30_000)

    await expect(recover(false)).resolves.toBe(0)
    expect(queue().map(([, state]) => state)).toEqual([
      'retry',
      'cancelled',
      'cancelled',
      'cancelled',
    ])

    boss.jobs[0]!.startAfter = new Date(0)
    await expect(recover(false)).resolves.toBe(3)
  })

  it('gives up a piece that keeps taking the worker down, also across restarts', async () => {
    const { boss, failures, ids, queue, recover } = await film()
    const lost = { value: { message: 'job heartbeat timeout' } }
    boss.add(ids[0]!, 'failed', lost, 5)
    for (const id of ids.slice(1)) boss.add(id, 'created')

    await recover(true)
    expect(queue()[0]).toEqual([1, 'retry'])

    Object.assign(boss.jobs[0]!, { state: 'failed', retryCount: 10 })
    await recover(true)
    expect(failures).toEqual(new Map([[ids[0], 'WORKER_LOST']]))
    expect(queue()).toEqual([
      [2, 'created'],
      [3, 'created'],
      [4, 'created'],
    ])
    await recover(true)
    expect(failures.size).toBe(1)
  })

  it('never puts a piece in behind the ones that follow it in the film', async () => {
    const { boss, failures, ids, queue, ready, recover } = await film()
    ready.add(ids[0]!)
    ready.add(ids[2]!)
    ready.add(ids[3]!)
    boss.add(ids[1]!, 'cancelled')

    await recover(false)

    expect(failures).toEqual(new Map([[ids[1], 'PIECE_OUT_OF_ORDER']]))
    expect(queue()).toEqual([])
  })
})

describe('taking in a piece next to lost ones', () => {
  it('leaves a gap as long as the lost pieces', async () => {
    const { failures, ids, ledger, pieces, spoolRoot } = await film()
    failures.set(ids[1]!, 'INVALID_SAMPLE_TIMING')
    failures.set(ids[2]!, 'NO_VIDEO_SAMPLES')
    const taken: MediaIngestEnvelope[] = []
    const ingest = async (piece: MediaIngestEnvelope) => {
      taken.push(piece)
    }

    await takeInPiece(pieces[3]!, { spoolRoot, ledger, ingest })

    // From the start of the second piece to the start of the fourth.
    expect(taken).toEqual([{ ...pieces[3], explicitGapBeforeUs: '120954000' }])
  })

  it('starts the film at its first readable piece and skips a piece already given up', async () => {
    const { failures, ids, ledger, pieces, spoolRoot } = await film()
    failures.set(ids[0]!, 'NO_VIDEO_SAMPLES')
    const taken: MediaIngestEnvelope[] = []
    const ingest = async (piece: MediaIngestEnvelope) => {
      taken.push(piece)
    }

    await takeInPiece(pieces[0]!, { spoolRoot, ledger, ingest })
    await takeInPiece(pieces[1]!, { spoolRoot, ledger, ingest })
    await takeInPiece(pieces[2]!, { spoolRoot, ledger, ingest })

    expect(taken).toEqual([pieces[1], pieces[2]])
  })
})
