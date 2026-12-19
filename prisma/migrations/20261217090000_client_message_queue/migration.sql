-- Owner, 2026-12-17: clients get messages only in client hours (8:00–18:00 Los Angeles by default).
-- A message written outside them waits in this table and goes at the next start of the window.
-- Additive: a new table only. The old code never reads it, so a rollback leaves it unused.
CREATE TABLE IF NOT EXISTS "client_message_queue" (
  "client_message_queue_id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "dedupe_key" VARCHAR(80) NOT NULL,
  "channel" VARCHAR(20) NOT NULL,
  "fallback_channel" VARCHAR(20),
  "to_address" VARCHAR(191) NOT NULL,
  "subject" VARCHAR(500),
  "body" TEXT NOT NULL,
  "kind" VARCHAR(60) NOT NULL,
  "legacy_order_id" VARCHAR(100),
  "legacy_client_id" VARCHAR(100),
  "actor_user_id" UUID,
  "meta" JSONB,
  "send_after" TIMESTAMPTZ(6) NOT NULL,
  "weekend_agreed" BOOLEAN NOT NULL DEFAULT false,
  "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" VARCHAR(300),
  "provider_id" VARCHAR(120),
  "sent_channel" VARCHAR(20),
  "claimed_at" TIMESTAMPTZ(6),
  "sent_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "client_message_queue_pkey" PRIMARY KEY ("client_message_queue_id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "client_message_queue_dedupe_key_key" ON "client_message_queue"("dedupe_key");
CREATE INDEX IF NOT EXISTS "client_message_queue_status_send_after_created_at_idx" ON "client_message_queue"("status", "send_after", "created_at");
CREATE INDEX IF NOT EXISTS "client_message_queue_legacy_order_id_idx" ON "client_message_queue"("legacy_order_id");
