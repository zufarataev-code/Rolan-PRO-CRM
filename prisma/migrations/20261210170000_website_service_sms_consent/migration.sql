CREATE TABLE "website_service_sms_consents" (
  "lead_id" UUID PRIMARY KEY REFERENCES "leads"("lead_id") ON DELETE CASCADE ON UPDATE CASCADE,
  "phone" VARCHAR(16) NOT NULL,
  "google_phone_hash" CHAR(64) NOT NULL,
  "meta_phone_hash" CHAR(64) NOT NULL,
  "version" VARCHAR(40) NOT NULL,
  "source_path" VARCHAR(512) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6) NOT NULL,
  "text" TEXT NOT NULL
);
CREATE INDEX "website_service_sms_consents_google_phone_hash_idx" ON "website_service_sms_consents"("google_phone_hash");
CREATE INDEX "website_service_sms_consents_meta_phone_hash_idx" ON "website_service_sms_consents"("meta_phone_hash");
