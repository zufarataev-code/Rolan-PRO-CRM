-- Owner, 2026-12-07: the AI gateway key (Claude / ChatGPT) reads by default;
-- writing into the CRM is a separate switch the owner turns on per key.
ALTER TABLE "integration_api_keys" ADD COLUMN IF NOT EXISTS "allow_writes" BOOLEAN NOT NULL DEFAULT false;
