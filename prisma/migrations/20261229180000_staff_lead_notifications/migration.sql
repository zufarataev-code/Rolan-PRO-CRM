-- Per-user choice for new-lead notices, and the cabinet the person last opened.
-- Additive only: existing rows stay valid, rollback does not need these columns.

ALTER TABLE "users" ADD COLUMN "notify_new_leads" BOOLEAN;
ALTER TABLE "users" ADD COLUMN "active_cabinet" VARCHAR(20);

-- Defaults: office roles on, field roles off. A later owner checkbox can change either.
UPDATE "users" AS u
SET "notify_new_leads" = TRUE
WHERE EXISTS (
  SELECT 1
  FROM "user_access" AS ua
  JOIN "roles" AS r ON r."role_id" = ua."role_id"
  WHERE ua."user_id" = u."user_id"
    AND ua."is_active" = TRUE
    AND r."is_active" = TRUE
    AND r."code" IN ('OWNER', 'MANAGER')
);

UPDATE "users"
SET "notify_new_leads" = FALSE
WHERE "notify_new_leads" IS NULL;
