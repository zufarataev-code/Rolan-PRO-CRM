-- The owner pastes the team bot's token in CRM settings; it is stored encrypted and never sent back to the
-- browser. TELEGRAM_BOT_TOKEN on the server still wins.
CREATE TABLE IF NOT EXISTS "telegram_settings" (
  "settings_id" VARCHAR(20) NOT NULL DEFAULT 'primary',
  "token_encrypted" TEXT NOT NULL,
  "bot_username" VARCHAR(64) NOT NULL DEFAULT '',
  "webhook_secret" VARCHAR(64) NOT NULL DEFAULT '',
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "telegram_settings_pkey" PRIMARY KEY ("settings_id")
);
