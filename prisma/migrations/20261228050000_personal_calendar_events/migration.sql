-- «Создать событие» without a project: a person's own calendar event with its own colour. New table only.

-- CreateTable
CREATE TABLE "personal_calendar_events" (
    "event_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "note" VARCHAR(1000) NOT NULL DEFAULT '',
    "color" VARCHAR(7) NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "personal_calendar_events_pkey" PRIMARY KEY ("event_id")
);

-- CreateIndex
CREATE INDEX "personal_calendar_events_user_id_starts_at_idx" ON "personal_calendar_events"("user_id", "starts_at");
