-- Лид перед замером (Owner, 2026-12-17): адрес объекта и, для компании, юридический адрес. Additive only:
-- three nullable/defaulted columns, nothing existing changes, so a rollback of the app is safe.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "site_address" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "legal_address" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "legal_address_same" BOOLEAN NOT NULL DEFAULT true;
