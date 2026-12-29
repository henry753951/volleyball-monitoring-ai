-- Finished jobs that still wait for a worker are few among tens of thousands.
CREATE INDEX "ProviderJob_workKind_stage_idx" ON "ProviderJob"("workKind", "stage");
CREATE INDEX "AiJob_submissionId_idx" ON "AiJob"("submissionId");
CREATE INDEX "AiJob_providerJobId_idx" ON "AiJob"("providerJobId");
CREATE INDEX "AnalysisRun_submissionId_idx" ON "AnalysisRun"("submissionId");
