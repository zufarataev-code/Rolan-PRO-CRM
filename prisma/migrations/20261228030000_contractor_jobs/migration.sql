-- «Задание подрядчику»: job notices sent by SMS to outside workers. New table only.

-- CreateTable
CREATE TABLE "contractor_jobs" (
    "job_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "contractor_id" UUID NOT NULL,
    "contractor_name" VARCHAR(160) NOT NULL DEFAULT '',
    "phone" VARCHAR(40) NOT NULL DEFAULT '',
    "legacy_order_id" VARCHAR(120) NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "details" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "message_sid" VARCHAR(80),
    "send_error" VARCHAR(300),
    "sent_at" TIMESTAMPTZ(6),
    "opened_at" TIMESTAMPTZ(6),
    "confirmed_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contractor_jobs_pkey" PRIMARY KEY ("job_id")
);

-- CreateIndex
CREATE INDEX "contractor_jobs_legacy_order_id_created_at_idx" ON "contractor_jobs"("legacy_order_id", "created_at");

