-- Additive only: older code ignores the new tables and column, so a rollback past this is safe.
-- AlterTable
ALTER TABLE "integration_api_keys" ADD COLUMN     "organization_id" VARCHAR(140);

-- CreateTable
CREATE TABLE "do_not_call_numbers" (
    "phone" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(300) NOT NULL DEFAULT '',
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "do_not_call_numbers_pkey" PRIMARY KEY ("phone")
);

-- CreateTable
CREATE TABLE "pwi_phone_calls" (
    "call_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "provider_call_id" VARCHAR(140) NOT NULL,
    "contact_id" VARCHAR(140),
    "direction" VARCHAR(10),
    "phone_number" VARCHAR(16),
    "our_number" VARCHAR(16),
    "status" VARCHAR(20) NOT NULL,
    "duration_seconds" INTEGER,
    "started_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pwi_phone_calls_pkey" PRIMARY KEY ("call_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pwi_phone_calls_provider_call_id_key" ON "pwi_phone_calls"("provider_call_id");

-- CreateIndex
CREATE INDEX "pwi_phone_calls_phone_number_idx" ON "pwi_phone_calls"("phone_number");

