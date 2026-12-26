-- What kind of hit it was, as a person said it. It always wins over the AI.
CREATE TABLE "AnalysisHitKind" (
  "analysisRunId" UUID NOT NULL,
  "contactId" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "updatedByUserId" UUID NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalysisHitKind_pkey" PRIMARY KEY ("analysisRunId", "contactId"),
  CONSTRAINT "AnalysisHitKind_kind_check" CHECK ("kind" IN ('serve', 'receive', 'set', 'spike', 'block')),
  CONSTRAINT "AnalysisHitKind_analysisRunId_fkey" FOREIGN KEY ("analysisRunId")
    REFERENCES "AnalysisRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
