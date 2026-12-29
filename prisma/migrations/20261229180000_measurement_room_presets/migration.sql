-- Measurement property type and owner-editable room names. Additive only:
-- existing surveys stay unchanged (property_type remains NULL = residential in the app).

-- AlterTable
ALTER TABLE "surveys" ADD COLUMN "property_type" VARCHAR(20);

-- CreateTable
CREATE TABLE "measurement_room_presets" (
    "preset_id" VARCHAR(80) NOT NULL,
    "property_type" VARCHAR(20) NOT NULL,
    "name_ru" VARCHAR(160) NOT NULL,
    "name_en" VARCHAR(160) NOT NULL,
    "numbered" BOOLEAN NOT NULL DEFAULT false,
    "facade" BOOLEAN NOT NULL DEFAULT false,
    "custom" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "measurement_room_presets_pkey" PRIMARY KEY ("preset_id")
);

-- CreateIndex
CREATE INDEX "measurement_room_presets_property_type_sort_order_idx" ON "measurement_room_presets"("property_type", "sort_order");
