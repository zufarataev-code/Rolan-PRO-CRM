-- Undo the first backfill if that version already ran: a stored true/false
-- would ignore later role-checkbox changes. NULL means «use the role rule».
UPDATE "users" SET "notify_new_leads" = NULL;
