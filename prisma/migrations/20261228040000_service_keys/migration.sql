-- «Центр управления»: encrypted keys of the outside services, entered by the owner. New table only.

-- CreateTable
CREATE TABLE "service_keys" (
    "service_id" VARCHAR(40) NOT NULL,
    "secret_encrypted" TEXT NOT NULL,
    "key_hint" VARCHAR(4) NOT NULL DEFAULT '',
    "check_ok" BOOLEAN,
    "check_note" VARCHAR(200) NOT NULL DEFAULT '',
    "expires_at" TIMESTAMPTZ(6),
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "service_keys_pkey" PRIMARY KEY ("service_id")
);
