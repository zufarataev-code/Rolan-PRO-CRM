-- Installer cabinet: the working day, corrections, hourly terms and paper marks. New tables only.

-- CreateTable
CREATE TABLE "installer_day_events" (
    "day_event_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "activity" VARCHAR(16),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacy_order_id" VARCHAR(120),
    "order_label" VARCHAR(200),
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "accuracy_meters" DECIMAL(10,2),
    "away_miles" DECIMAL(8,2),
    "trip_miles" DECIMAL(8,1),
    "trip_purpose" VARCHAR(60),
    "note" VARCHAR(300),
    "windows_done" INTEGER,
    "meal_free" BOOLEAN,
    "voided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installer_day_events_pkey" PRIMARY KEY ("day_event_id")
);

-- CreateTable
CREATE TABLE "installer_day_reviews" (
    "day_review_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "old_at" TIMESTAMPTZ(6),
    "new_at" TIMESTAMPTZ(6),
    "new_until" TIMESTAMPTZ(6),
    "reason" VARCHAR(300),
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installer_day_reviews_pkey" PRIMARY KEY ("day_review_id")
);

-- CreateTable
CREATE TABLE "installer_pay_terms" (
    "pay_term_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "hourly_rate" DECIMAL(8,2) NOT NULL,
    "weekly_hours" DECIMAL(5,2) NOT NULL DEFAULT 40,
    "starts_on" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installer_pay_terms_pkey" PRIMARY KEY ("pay_term_id")
);

-- CreateTable
CREATE TABLE "installer_paper_marks" (
    "paper_mark_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "paper" VARCHAR(16) NOT NULL,
    "tax_year" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(16) NOT NULL DEFAULT 'done',
    "marked_by" UUID NOT NULL,
    "marked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installer_paper_marks_pkey" PRIMARY KEY ("paper_mark_id")
);

-- CreateIndex
CREATE INDEX "installer_day_events_user_id_work_date_idx" ON "installer_day_events"("user_id", "work_date");

-- CreateIndex
CREATE INDEX "installer_day_events_work_date_idx" ON "installer_day_events"("work_date");

-- CreateIndex
CREATE INDEX "installer_day_reviews_user_id_work_date_idx" ON "installer_day_reviews"("user_id", "work_date");

-- CreateIndex
CREATE INDEX "installer_day_reviews_status_idx" ON "installer_day_reviews"("status");

-- CreateIndex
CREATE UNIQUE INDEX "installer_pay_terms_user_id_starts_on_key" ON "installer_pay_terms"("user_id", "starts_on");

-- CreateIndex
CREATE UNIQUE INDEX "installer_paper_marks_user_id_paper_tax_year_key" ON "installer_paper_marks"("user_id", "paper", "tax_year");

-- AddForeignKey
ALTER TABLE "installer_day_events" ADD CONSTRAINT "installer_day_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installer_day_reviews" ADD CONSTRAINT "installer_day_reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installer_pay_terms" ADD CONSTRAINT "installer_pay_terms_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installer_paper_marks" ADD CONSTRAINT "installer_paper_marks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
