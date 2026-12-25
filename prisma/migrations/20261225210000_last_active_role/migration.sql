-- Remembers the cabinet a person with several roles last opened.
-- Additive and nullable: a rollback past this release stays safe.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_active_role" VARCHAR(50);
