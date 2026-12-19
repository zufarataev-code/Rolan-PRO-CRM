-- КП повторному клиенту (Owner, 2026-12-18): в КП имя и адрес объекта из проекта, а не со старой карточки
-- клиента, найденной по телефону или почте. Additive only: two nullable columns, old КП keep showing the
-- client card (the app falls back to it when they are empty), so a rollback of the app is safe.
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "recipient_name" VARCHAR(160);
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "job_address" TEXT;
