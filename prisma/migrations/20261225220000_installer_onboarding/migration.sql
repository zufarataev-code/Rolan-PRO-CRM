-- First-login course and contract of an installer. Additive: two new tables, nothing existing
-- changes, and older code ignores them, so a rollback past this migration is safe.
CREATE TABLE "installer_course_progress" (
    "user_id" UUID NOT NULL,
    "course_version" VARCHAR(20) NOT NULL,
    "lessons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attempt" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER,
    "passed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "installer_course_progress_pkey" PRIMARY KEY ("user_id", "course_version")
);

CREATE TABLE "installer_contracts" (
    "contract_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "body_hash" VARCHAR(64) NOT NULL,
    "company_signer" VARCHAR(160) NOT NULL,
    "offered_by" UUID NOT NULL,
    "offered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signed_name" VARCHAR(160),
    "signed_at" TIMESTAMPTZ(6),
    "signed_user_agent" TEXT,
    "withdrawn_at" TIMESTAMPTZ(6),

    CONSTRAINT "installer_contracts_pkey" PRIMARY KEY ("contract_id")
);

CREATE INDEX "installer_contracts_user_id_offered_at_idx" ON "installer_contracts"("user_id", "offered_at");

ALTER TABLE "installer_course_progress" ADD CONSTRAINT "installer_course_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "installer_contracts" ADD CONSTRAINT "installer_contracts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "installer_contracts" ADD CONSTRAINT "installer_contracts_offered_by_fkey" FOREIGN KEY ("offered_by") REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
