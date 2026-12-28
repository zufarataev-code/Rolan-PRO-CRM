-- Additive: existing contractors stay active. A rollback past this column is safe
-- because older code ignores it.
ALTER TABLE "contractors" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
