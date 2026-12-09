-- Owner, 2026-12-08: «Давай подключим Chase для приёма платежей».
-- Chase QuickAccept has no API: the manager makes a payment link for the exact
-- deposit amount in the Chase app and pastes it into the proposal. The amount
-- is kept with the link so a changed deposit never sends the client to a link
-- for the old sum.
ALTER TABLE "deposits" ADD COLUMN IF NOT EXISTS "chase_payment_link" TEXT;
ALTER TABLE "deposits" ADD COLUMN IF NOT EXISTS "chase_payment_amount" DECIMAL(12,2);
ALTER TABLE "deposits" ADD COLUMN IF NOT EXISTS "chase_link_set_at" TIMESTAMPTZ(6);
