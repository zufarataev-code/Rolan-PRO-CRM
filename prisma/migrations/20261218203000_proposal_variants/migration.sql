-- Owner, 2026-12-18: several КП options for one project (additive, rollback-safe).
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "variant_group" UUID;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "variant_label" VARCHAR(80);
CREATE INDEX IF NOT EXISTS "proposals_variant_group_idx" ON "proposals"("variant_group");
