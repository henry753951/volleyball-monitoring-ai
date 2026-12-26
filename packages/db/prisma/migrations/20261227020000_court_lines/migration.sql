-- Where the court lies in the picture: { mode: auto | locked, locks: [{ captureSessionId, fromUs, courtToImage }] }.
ALTER TABLE "Match" ADD COLUMN "courtLines" JSONB;
