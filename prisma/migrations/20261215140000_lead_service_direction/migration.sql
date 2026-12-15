-- Service a lead is about, picked by a manager (smart / solar / privacy / decor / safety).
-- Empty means the CRM works it out from the campaign, site page, form answer or call tracking number.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "service_direction" VARCHAR(20);
