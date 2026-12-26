-- The senior installer's order of work on site: what he did and when. New table only.

-- CreateTable
CREATE TABLE "installer_site_steps" (
    "site_step_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "legacy_order_id" VARCHAR(120) NOT NULL,
    "order_label" VARCHAR(200),
    "step" VARCHAR(16) NOT NULL,
    "answer" VARCHAR(16),
    "note" VARCHAR(500),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "voided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installer_site_steps_pkey" PRIMARY KEY ("site_step_id")
);

-- CreateIndex
CREATE INDEX "installer_site_steps_legacy_order_id_idx" ON "installer_site_steps"("legacy_order_id");

-- CreateIndex
CREATE INDEX "installer_site_steps_user_id_occurred_at_idx" ON "installer_site_steps"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "installer_site_steps_occurred_at_idx" ON "installer_site_steps"("occurred_at");

-- AddForeignKey
ALTER TABLE "installer_site_steps" ADD CONSTRAINT "installer_site_steps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
