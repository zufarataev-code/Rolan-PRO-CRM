-- Owner, 2026-12-28: clients' letters become leads. Each letter is looked at once; additive, nothing is rewritten.
ALTER TABLE "gmail_messages" ADD COLUMN "lead_checked_at" TIMESTAMPTZ(6);
ALTER TABLE "gmail_messages" ADD COLUMN "lead_outcome" VARCHAR(40);
