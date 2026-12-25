-- Set when a person places or removes a set end or side change. Automation then leaves both alone.
ALTER TABLE "Match" ADD COLUMN "layoutByHumanAt" TIMESTAMP(3);
ALTER TABLE "RallySubmission" DROP COLUMN "autoSideChangeAt";
