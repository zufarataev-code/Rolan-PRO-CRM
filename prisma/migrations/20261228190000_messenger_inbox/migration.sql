-- Messenger and Instagram conversations in the CRM (owner, 2026-12-28). New tables only.
CREATE TABLE "messenger_contacts" (
  "contact_id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "platform" VARCHAR(20) NOT NULL,
  "page_id" VARCHAR(64) NOT NULL,
  "external_contact_id" VARCHAR(128) NOT NULL,
  "name" VARCHAR(160),
  "lead_id" UUID,
  "bot_paused_until" TIMESTAMPTZ(6),
  "last_inbound_at" TIMESTAMPTZ(6),
  "last_message_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "messenger_contacts_pkey" PRIMARY KEY ("contact_id")
);
CREATE TABLE "messenger_messages" (
  "message_id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "contact_id" UUID NOT NULL,
  "external_message_id" VARCHAR(255),
  "direction" VARCHAR(3) NOT NULL,
  "author" VARCHAR(10) NOT NULL,
  "actor_user_id" UUID,
  "body" TEXT NOT NULL,
  "attachments" JSONB,
  "status" VARCHAR(20) NOT NULL DEFAULT 'sent',
  "error_detail" VARCHAR(500),
  "from_history" BOOLEAN NOT NULL DEFAULT false,
  "sent_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "messenger_messages_pkey" PRIMARY KEY ("message_id")
);
CREATE TABLE "messenger_reads" (
  "contact_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "read_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "messenger_reads_pkey" PRIMARY KEY ("contact_id", "user_id")
);
CREATE UNIQUE INDEX "messenger_contacts_platform_page_id_external_contact_id_key" ON "messenger_contacts"("platform", "page_id", "external_contact_id");
CREATE INDEX "messenger_contacts_lead_id_idx" ON "messenger_contacts"("lead_id");
CREATE INDEX "messenger_contacts_last_message_at_idx" ON "messenger_contacts"("last_message_at");
CREATE UNIQUE INDEX "messenger_messages_external_message_id_key" ON "messenger_messages"("external_message_id");
CREATE INDEX "messenger_messages_contact_id_sent_at_idx" ON "messenger_messages"("contact_id", "sent_at");
ALTER TABLE "messenger_contacts" ADD CONSTRAINT "messenger_contacts_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("lead_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "messenger_messages" ADD CONSTRAINT "messenger_messages_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "messenger_contacts"("contact_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "messenger_reads" ADD CONSTRAINT "messenger_reads_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "messenger_contacts"("contact_id") ON DELETE CASCADE ON UPDATE CASCADE;
