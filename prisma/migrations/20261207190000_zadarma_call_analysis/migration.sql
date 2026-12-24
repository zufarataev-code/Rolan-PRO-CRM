-- Call review for cold calls: the owner presses «Разбор звонка», the server transcribes
-- the Zadarma recording and stores a Russian summary, manager mistakes and a suggested tag.
ALTER TABLE "zadarma_calls" ADD COLUMN "transcript" TEXT;
ALTER TABLE "zadarma_calls" ADD COLUMN "analysis" JSONB;
ALTER TABLE "zadarma_calls" ADD COLUMN "analyzed_at" TIMESTAMPTZ(6);
