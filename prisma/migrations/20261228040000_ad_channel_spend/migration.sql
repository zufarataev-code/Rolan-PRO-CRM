-- Ad spend by channel and month, written by the owner for analysis. New table only: nothing existing is touched.

-- CreateTable
CREATE TABLE "ad_channel_spend" (
    "ad_channel_spend_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "channel" VARCHAR(16) NOT NULL,
    "month" DATE NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "smart" DECIMAL(12,2),
    "protective" DECIMAL(12,2),
    "through_day" DATE,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_channel_spend_pkey" PRIMARY KEY ("ad_channel_spend_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ad_channel_spend_channel_month_key" ON "ad_channel_spend"("channel", "month");
