-- Colored lead-source tags. Additive only.
-- Old code ignores the new columns. Rollback of the app is safe.
-- Do not drop these columns in this release.

ALTER TABLE "leads" ADD COLUMN "source_tag" VARCHAR(40) NOT NULL DEFAULT 'unknown';
ALTER TABLE "leads" ADD COLUMN "source_tag_detail" VARCHAR(8);
ALTER TABLE "leads" ADD COLUMN "source_tag_method" VARCHAR(20) NOT NULL DEFAULT 'rule';
ALTER TABLE "leads" ADD COLUMN "source_tag_confidence" DECIMAL(4,3);
ALTER TABLE "leads" ADD COLUMN "source_raw" TEXT;
ALTER TABLE "leads" ADD COLUMN "source_tag_by" VARCHAR(80);
ALTER TABLE "leads" ADD COLUMN "source_tag_at" TIMESTAMPTZ(6);

CREATE INDEX "leads_source_tag_created_at_idx" ON "leads"("source_tag", "created_at");

CREATE TABLE "lead_source_settings" (
    "setting_key" VARCHAR(40) NOT NULL DEFAULT 'default',
    "ai_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_source_settings_pkey" PRIMARY KEY ("setting_key")
);
