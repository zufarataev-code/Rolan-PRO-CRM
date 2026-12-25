-- Owner, 2026-12-21: a second КП of the project with its own warranty (additive, rollback-safe).
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "warranty_years" SMALLINT;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "warranty_note" VARCHAR(200);
