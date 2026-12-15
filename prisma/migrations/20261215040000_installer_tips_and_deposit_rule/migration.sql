-- Installer tips and a company deposit rule. Both are additive.
-- Rollback of the app is safe: old code ignores these tables.
-- Do not drop them in the same release.

CREATE TABLE "installer_tips" (
    "installer_tip_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "legacy_order_id" VARCHAR(80),
    "installer_user_id" UUID,
    "service_family" VARCHAR(40) NOT NULL,
    "choice" VARCHAR(20) NOT NULL,
    "amount_usd" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "installer_tips_pkey" PRIMARY KEY ("installer_tip_id")
);

CREATE INDEX "installer_tips_legacy_order_id_idx" ON "installer_tips"("legacy_order_id");

CREATE TABLE "company_deposit_rules" (
    "company_deposit_rule_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "percent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "cap_usd" DECIMAL(12,2) NOT NULL DEFAULT 1000,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "company_deposit_rules_pkey" PRIMARY KEY ("company_deposit_rule_id")
);
