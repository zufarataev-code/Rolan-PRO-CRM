-- Скрыть размеры в КП (Owner, 2026-12-18): «клиенты наши размеры пересылают конкурентам … пока они approve не
-- дадут нам, мы размеры им не показываем». Additive only: one column with a default, old КП keep showing sizes,
-- so a rollback of the app is safe.
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "hide_sizes" BOOLEAN NOT NULL DEFAULT false;
