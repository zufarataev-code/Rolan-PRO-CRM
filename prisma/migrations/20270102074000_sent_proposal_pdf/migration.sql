CREATE TABLE "proposal_pdfs" (
    "proposal_id" UUID PRIMARY KEY REFERENCES "proposals"("proposal_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "queued_for" TIMESTAMPTZ(6),
    "content" BYTEA NOT NULL
);
