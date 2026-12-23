-- CreateEnum
CREATE TYPE "RallyProposalStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISMISSED');

-- AlterEnum
ALTER TYPE "ProviderWorkKind" ADD VALUE 'RALLY_SCAN';

-- CreateTable
CREATE TABLE "RallyScanRun" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "dvrProgramId" UUID NOT NULL,
    "requestedByUserId" UUID NOT NULL,
    "recipeNamespace" TEXT NOT NULL,
    "startUs" BIGINT NOT NULL,
    "endUs" BIGINT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RallyScanRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RallyScanChunk" (
    "id" UUID NOT NULL,
    "scanRunId" UUID NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "coreStartUs" BIGINT NOT NULL,
    "coreEndUs" BIGINT NOT NULL,
    "providerJobId" UUID NOT NULL,
    "materializedAt" TIMESTAMP(3),

    CONSTRAINT "RallyScanChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RallyProposal" (
    "id" UUID NOT NULL,
    "scanRunId" UUID NOT NULL,
    "startUs" BIGINT NOT NULL,
    "endUs" BIGINT NOT NULL,
    "confidencePermille" INTEGER NOT NULL,
    "status" "RallyProposalStatus" NOT NULL DEFAULT 'PENDING',
    "acceptedRallyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "RallyProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RallyScanRun_matchId_createdAt_idx" ON "RallyScanRun"("matchId", "createdAt");

-- CreateIndex
CREATE INDEX "RallyScanRun_dvrProgramId_status_idx" ON "RallyScanRun"("dvrProgramId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RallyScanChunk_providerJobId_key" ON "RallyScanChunk"("providerJobId");

-- CreateIndex
CREATE UNIQUE INDEX "RallyScanChunk_scanRunId_ordinal_key" ON "RallyScanChunk"("scanRunId", "ordinal");

-- CreateIndex
CREATE INDEX "RallyProposal_scanRunId_status_startUs_idx" ON "RallyProposal"("scanRunId", "status", "startUs");

-- CreateIndex
CREATE UNIQUE INDEX "RallyProposal_scanRunId_startUs_key" ON "RallyProposal"("scanRunId", "startUs");

-- AddForeignKey
ALTER TABLE "RallyScanRun" ADD CONSTRAINT "RallyScanRun_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RallyScanRun" ADD CONSTRAINT "RallyScanRun_dvrProgramId_fkey" FOREIGN KEY ("dvrProgramId") REFERENCES "DvrProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RallyScanRun" ADD CONSTRAINT "RallyScanRun_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RallyScanChunk" ADD CONSTRAINT "RallyScanChunk_scanRunId_fkey" FOREIGN KEY ("scanRunId") REFERENCES "RallyScanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RallyScanChunk" ADD CONSTRAINT "RallyScanChunk_providerJobId_fkey" FOREIGN KEY ("providerJobId") REFERENCES "ProviderJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RallyProposal" ADD CONSTRAINT "RallyProposal_scanRunId_fkey" FOREIGN KEY ("scanRunId") REFERENCES "RallyScanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

