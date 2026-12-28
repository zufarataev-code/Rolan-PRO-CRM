-- Film on its way: UPS parcels and the letters already read. New tables only.

-- CreateTable
CREATE TABLE "film_parcels" (
    "parcel_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tracking" VARCHAR(40) NOT NULL,
    "shipper" VARCHAR(160),
    "status" VARCHAR(20) NOT NULL DEFAULT 'new',
    "eta" VARCHAR(10),
    "eta_time" VARCHAR(20) NOT NULL DEFAULT '',
    "moved_from" VARCHAR(10),
    "moved_at" TIMESTAMPTZ(6),
    "delivered_on" VARCHAR(10),
    "reference_numbers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "place" VARCHAR(20) NOT NULL DEFAULT 'unsorted',
    "legacy_order_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "suggested_order_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" VARCHAR(20) NOT NULL DEFAULT 'ups_mail',
    "news_at" TIMESTAMPTZ(6),
    "checked_at" TIMESTAMPTZ(6),
    "asked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "film_parcels_pkey" PRIMARY KEY ("parcel_id")
);

-- CreateTable
CREATE TABLE "film_parcel_letters" (
    "message_id" VARCHAR(120) NOT NULL,
    "parcel_id" UUID,
    "sent_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "film_parcel_letters_pkey" PRIMARY KEY ("message_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "film_parcels_tracking_key" ON "film_parcels"("tracking");

-- CreateIndex
CREATE INDEX "film_parcels_place_status_idx" ON "film_parcels"("place", "status");

-- CreateIndex
CREATE INDEX "film_parcel_letters_parcel_id_idx" ON "film_parcel_letters"("parcel_id");

-- AddForeignKey
ALTER TABLE "film_parcel_letters" ADD CONSTRAINT "film_parcel_letters_parcel_id_fkey" FOREIGN KEY ("parcel_id") REFERENCES "film_parcels"("parcel_id") ON DELETE SET NULL ON UPDATE CASCADE;
