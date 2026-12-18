-- «Подрядчики»: directory of outside trades and service companies. Additive only:
-- a new table, nothing existing changes. Old code ignores it, so a rollback of the app is safe.
CREATE TABLE IF NOT EXISTS "contractors" (
    "contractor_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(160) NOT NULL DEFAULT '',
    "company" VARCHAR(160) NOT NULL DEFAULT '',
    "trades" VARCHAR(40)[] DEFAULT ARRAY[]::VARCHAR(40)[],
    "phone" VARCHAR(40) NOT NULL DEFAULT '',
    "email" VARCHAR(160) NOT NULL DEFAULT '',
    "area" VARCHAR(160) NOT NULL DEFAULT '',
    "source" VARCHAR(500) NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "contractors_pkey" PRIMARY KEY ("contractor_id")
);

CREATE INDEX IF NOT EXISTS "contractors_created_at_idx" ON "contractors"("created_at");
