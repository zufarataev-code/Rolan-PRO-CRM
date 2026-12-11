CREATE TABLE "website_service_sms_consents" (
  "lead_id" UUID PRIMARY KEY REFERENCES "leads"("lead_id") ON DELETE CASCADE ON UPDATE CASCADE,
  "phone" VARCHAR(16) NOT NULL,
  "version" VARCHAR(40) NOT NULL,
  "source_path" VARCHAR(512) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6) NOT NULL,
  "text" TEXT NOT NULL
);
CREATE TABLE "service_sms_ad_exclusions" (
  "google_phone_hash" CHAR(64) PRIMARY KEY,
  "meta_phone_hash" CHAR(64) NOT NULL
);
CREATE UNIQUE INDEX "service_sms_ad_exclusions_meta_phone_hash_key" ON "service_sms_ad_exclusions"("meta_phone_hash");
