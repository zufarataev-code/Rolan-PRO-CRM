import { CallAnalysisError, analyzeZadarmaCall } from "@/features/zadarma/call-analysis";
import { normalizeAnalysisTags } from "@/features/zadarma/call-analysis-core";
import { AUTO_REVIEW_BATCH, AUTO_REVIEW_MIN_SECONDS, AUTO_REVIEW_QUEUE_LIMIT, autoReviewBlocked, autoReviewEnabled, autoReviewSince, exhaustedAutoReviewIds, pickAutoReviewCalls } from "@/features/zadarma/auto-review-core";
import { getZadarmaConfig } from "@/features/zadarma/service";
import { prisma } from "@/lib/db";

const attempts = new Map<string, number>();
let running = false;
let pausedUntil = 0;

/**
 * One pass: the newest recorded calls without a review get one, through the same path as the owner's
 * «Расшифровать» (speech-to-text of the Zadarma recording, then the Russian review), stored on the call.
 */
export async function runAutoCallReviewCycle(now = new Date()) {
  if (running || Date.now() < pausedUntil || !autoReviewEnabled() || !getZadarmaConfig().ready) return;
  running = true;
  try {
    // Short calls and calls given up on are filtered in the query, before the limit, so they can't block newer ones.
    const exhausted = exhaustedAutoReviewIds(attempts);
    const calls = await prisma.zadarmaCall.findMany({
      where: {
        is_recorded: true,
        analyzed_at: null,
        started_at: { gte: autoReviewSince(now) },
        ended_at: { not: null },
        duration_seconds: { gte: AUTO_REVIEW_MIN_SECONDS },
        ...(exhausted.length ? { pbx_call_id: { notIn: exhausted } } : {}),
      },
      orderBy: { started_at: "asc" },
      take: 50,
      select: { pbx_call_id: true, duration_seconds: true, is_recorded: true, analyzed_at: true },
    });
    // A call still waiting for the server's speech-to-text (long calls wait for the night) does not take a
    // review slot, so it never holds newer calls back; it is picked up again once its text is ready.
    let reviewed = 0;
    for (const id of pickAutoReviewCalls(calls, attempts, AUTO_REVIEW_QUEUE_LIMIT)) {
      if (reviewed >= AUTO_REVIEW_BATCH) break;
      try {
        const result = await analyzeZadarmaCall(id, { tags: normalizeAnalysisTags(null) });
        if (result.status !== "queued") reviewed += 1;
      } catch (error) {
        const code = error instanceof CallAnalysisError ? error.code : "";
        if (autoReviewBlocked(code)) {
          // Keys or the speech service are missing: wait an hour instead of failing every call.
          pausedUntil = Date.now() + 60 * 60 * 1000;
          console.warn("[Zadarma] automatic call review paused:", error instanceof Error ? error.message : error);
          return;
        }
        attempts.set(id, (attempts.get(id) ?? 0) + 1);
        reviewed += 1;
        console.warn("[Zadarma] automatic call review failed", id, error instanceof Error ? error.message : error);
      }
    }
  } finally {
    running = false;
  }
}

/** Started once per server process from instrumentation.ts. Every five minutes. */
export function startAutoCallReviewScheduler() {
  const holder = globalThis as unknown as Record<string, unknown>;
  if (holder.__rolanproAutoCallReview) return;
  holder.__rolanproAutoCallReview = setInterval(() => {
    runAutoCallReviewCycle().catch((error) => console.error("[Zadarma] automatic call review cycle failed", error instanceof Error ? error.message : error));
  }, 5 * 60 * 1000);
}
