-- Owner, 2026-12-22: AI assistant connector. Additive only. The switch starts off.
CREATE TABLE IF NOT EXISTS "ai_assistant_settings" (
  "settings_id" VARCHAR(20) NOT NULL DEFAULT 'primary',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "ai_assistant_settings_pkey" PRIMARY KEY ("settings_id")
);

INSERT INTO "ai_assistant_settings" ("settings_id", "enabled")
VALUES ('primary', false)
ON CONFLICT ("settings_id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "ai_oauth_clients" (
  "client_id" VARCHAR(80) NOT NULL,
  "client_name" VARCHAR(120) NOT NULL,
  "redirect_uris" TEXT[] NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "last_used_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  CONSTRAINT "ai_oauth_clients_pkey" PRIMARY KEY ("client_id")
);

CREATE TABLE IF NOT EXISTS "ai_oauth_codes" (
  "code_hash" CHAR(64) NOT NULL,
  "client_id" VARCHAR(80) NOT NULL,
  "redirect_uri" TEXT NOT NULL,
  "code_challenge" VARCHAR(128) NOT NULL,
  "owner_user_id" UUID NOT NULL,
  "scopes" TEXT[] NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "used_at" TIMESTAMPTZ(6),
  CONSTRAINT "ai_oauth_codes_pkey" PRIMARY KEY ("code_hash")
);

CREATE INDEX IF NOT EXISTS "ai_oauth_codes_client_id_idx" ON "ai_oauth_codes" ("client_id");

CREATE TABLE IF NOT EXISTS "ai_oauth_tokens" (
  "token_id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "token_hash" CHAR(64) NOT NULL,
  "token_prefix" VARCHAR(16) NOT NULL,
  "client_id" VARCHAR(80) NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "scopes" TEXT[] NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "last_used_at" TIMESTAMPTZ(6),
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "ai_oauth_tokens_pkey" PRIMARY KEY ("token_id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_oauth_tokens_token_hash_key" ON "ai_oauth_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "ai_oauth_tokens_client_id_idx" ON "ai_oauth_tokens" ("client_id");
