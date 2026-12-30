-- Additive indexes for the lead list and the lead history reads.
-- Safe to roll back: dropping these indexes does not remove rows.

CREATE INDEX "leads_created_at_idx" ON "leads"("created_at");

CREATE INDEX "activity_log_entity_type_entity_id_action_key_idx" ON "activity_log"("entity_type", "entity_id", "action_key");
