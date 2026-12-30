-- Stored project film cost and margin. Additive: no existing table or row changes.
-- Safe to roll back by dropping this table.

CREATE TABLE "project_cost_cache" (
    "project_id" VARCHAR(80) NOT NULL,
    "input_hash" VARCHAR(64) NOT NULL,
    "film_cost" DECIMAL(12,2) NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "direct_costs" DECIMAL(12,2) NOT NULL,
    "margin_pct" DECIMAL(6,1),
    "cutting" JSONB,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "project_cost_cache_pkey" PRIMARY KEY ("project_id")
);
