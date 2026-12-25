-- Captures from before this release keep their manual flow; every later one is followed by the AI.
ALTER TABLE "CaptureSession" ADD COLUMN "autoScan" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CaptureSession" ALTER COLUMN "autoScan" SET DEFAULT true;
ALTER TABLE "RallyScanRun" ADD COLUMN "live" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "cursorUs" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "openStartUs" BIGINT;
ALTER TABLE "RallyScanChunk" ADD COLUMN "closed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "final" BOOLEAN NOT NULL DEFAULT false;
-- One capture has one follower, whichever server process creates it.
CREATE UNIQUE INDEX "RallyScanRun_live_program_key" ON "RallyScanRun"("dvrProgramId") WHERE "live";
