-- Results the system worked out by itself. They live beside the human decision and never replace it.
ALTER TABLE "RallySubmission"
  ADD COLUMN "autoScoringCourtSide" "CourtSide",
  ADD COLUMN "autoScoringBasis" TEXT,
  ADD COLUMN "autoSideChangeAt" TIMESTAMP(3);

ALTER TABLE "MatchSet" ADD COLUMN "winnerAutomatic" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CourtSideSwapMarker" ADD COLUMN "automatic" BOOLEAN NOT NULL DEFAULT false;

-- The device session a fully automatic scan marks and submits its rallies with.
ALTER TABLE "RallyScanRun"
  ADD COLUMN "automaticDeviceSessionId" UUID,
  ADD COLUMN "automaticRole" "UserRole";
