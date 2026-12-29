import type { PrismaClient } from '@volleyball-monitoring/db'
import { JobStatus, ProcessingStatus, type Prisma } from '@volleyball-monitoring/db/client'

/*
 * An engine works on a ProviderJob, while the pages follow the AiJob and the rally it belongs to.
 * Whatever ends one of them has to end the others in the same transaction.
 */
type Client = Prisma.TransactionClient | PrismaClient

/** Nobody waits for the analysis of these submissions any more: the engine is told to stop. */
export async function cancelAnalysisWork(tx: Client, submissionIds: string[], now = new Date()) {
  const jobs = await tx.aiJob.findMany({
    where: { submissionId: { in: submissionIds }, providerJobId: { not: null } },
    select: { providerJobId: true },
  })
  if (!jobs.length) return
  await tx.providerJob.updateMany({
    where: {
      id: { in: jobs.map(job => job.providerJobId!) },
      status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
    },
    data: {
      status: JobStatus.CANCELLED,
      cancelRequestedAt: now,
      completedAt: now,
      leasedUntil: null,
    },
  })
}

/** Shows on the rally what its job is doing, unless a newer version of the rally took over. */
export async function showOnRally(
  tx: Client,
  submissionId: string,
  processingStatus: ProcessingStatus,
) {
  await tx.rally.updateMany({
    where: { activeSubmissionId: submissionId, voidedAt: null },
    data: { processingStatus },
  })
}

/** The analysis will not come. The rally says so, and a person can ask for it again. */
export async function failAnalysisWork(
  tx: Client,
  providerJobId: string,
  error: { code: string; message: string },
  now = new Date(),
) {
  const job = await tx.aiJob.findFirst({
    where: { providerJobId },
    select: { id: true, submissionId: true },
  })
  if (!job) return
  await tx.aiJob.update({
    where: { id: job.id },
    data: {
      status: JobStatus.FAILED,
      errorCode: error.code.slice(0, 128),
      errorMessage: error.message.slice(0, 500),
      lastCallbackAt: now,
      completedAt: now,
    },
  })
  await showOnRally(tx, job.submissionId, ProcessingStatus.FAILED)
}
