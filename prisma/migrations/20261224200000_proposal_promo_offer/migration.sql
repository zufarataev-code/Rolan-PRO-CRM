-- Owner, 2026-12-24: each КП of the project may carry its own offer — base and promo price per sq ft,
-- a promo deadline, what is included and a video (additive, rollback-safe).
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "promo_offer" JSONB;
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "promo_accepted_at" TIMESTAMPTZ(6);
