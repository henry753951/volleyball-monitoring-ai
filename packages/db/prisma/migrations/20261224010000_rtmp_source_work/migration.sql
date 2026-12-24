-- An RTMP source is pushed by the encoder, so it has neither a URL nor an import key.
ALTER TABLE "MediaSourceWork" DROP CONSTRAINT "MediaSourceWork_source_config_check";
ALTER TABLE "MediaSourceWork" ADD CONSTRAINT "MediaSourceWork_source_config_check" CHECK (
  ("sourceKind" = 'youtube' AND "sourceUrl" IS NOT NULL AND "importKey" IS NULL)
  OR
  ("sourceKind" = 'local_mp4' AND "sourceUrl" IS NULL AND "importKey" IS NOT NULL)
  OR
  ("sourceKind" = 'rtmp' AND "sourceUrl" IS NULL AND "importKey" IS NULL)
);
