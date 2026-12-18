-- Owner, 2026-12-18: one КП with the whole-scope discount and the manager's named variants (additive, rollback-safe).
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "scope_discount_percent" DECIMAL(5,2);
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "scope_discount_amount" DECIMAL(12,2);
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "scope_options" JSONB;
