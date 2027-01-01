-- Immutable published compensation agreements. The record is separate from the
-- payroll ledger; signing never creates a payment or rewrites earlier terms.
CREATE TABLE "manager_pay_agreements" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "subject_id" UUID NOT NULL REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "owner_id" UUID NOT NULL REFERENCES "users"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "effective_month" VARCHAR(7) NOT NULL,
  "legal_name" TEXT NOT NULL,
  "jurisdiction" TEXT NOT NULL,
  "relationship" TEXT NOT NULL,
  "document" TEXT NOT NULL,
  "digest" VARCHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "owner_signed_name" TEXT NOT NULL,
  "owner_signed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "employee_signed_name" TEXT,
  "employee_signed_at" TIMESTAMPTZ(6),
  CONSTRAINT "manager_pay_agreements_employee_signature" CHECK (("employee_signed_name" IS NULL) = ("employee_signed_at" IS NULL)),
  CONSTRAINT "manager_pay_agreements_version_unique" UNIQUE ("subject_id","effective_month","digest")
);
CREATE INDEX "manager_pay_agreements_subject_id_idx" ON "manager_pay_agreements"("subject_id","created_at" DESC);
