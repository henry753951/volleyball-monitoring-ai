-- The colours of both teams, shared by every page and device: { by, colors: { team id: colour } }.
ALTER TABLE "Match" ADD COLUMN "kitColors" JSONB;
