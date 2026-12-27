-- One reception per rally. Clearing a note keeps its version for other editors.
CREATE TABLE "RallyScouting" (
    "rallyId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "note" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RallyScouting_pkey" PRIMARY KEY ("rallyId"),
    CONSTRAINT "RallyScouting_version_check" CHECK ("version" > 0),
    CONSTRAINT "RallyScouting_note_check" CHECK (jsonb_typeof("note") = 'object'),
    CONSTRAINT "RallyScouting_rallyId_fkey" FOREIGN KEY ("rallyId")
        REFERENCES "Rally"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RallyScouting_teamId_fkey" FOREIGN KEY ("teamId")
        REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
