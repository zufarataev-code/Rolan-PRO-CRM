/**
 * Every recorded call is listened to by itself (Owner, 2026-12-19: «нужно, чтобы ты слушал и давал мне анализ»).
 * The pure rules of which calls the background review takes next; the cycle lives in auto-review.ts.
 */

/** Shorter calls are a ring, a voicemail greeting or a hang-up: nothing to review. */
export const AUTO_REVIEW_MIN_SECONDS = 30;
/** Calls older than this are not reviewed by themselves (the owner can still press «Расшифровать»). */
export const AUTO_REVIEW_MAX_AGE_DAYS = 3;
/** A call that failed this many times is left for the owner's button. */
export const AUTO_REVIEW_MAX_ATTEMPTS = 2;
/** Calls per cycle, so one busy hour does not flood the speech and AI services. */
export const AUTO_REVIEW_BATCH = 2;
/** Calls a cycle may hand to the self-hosted speech queue; waiting in that queue costs nothing and does not use up the batch. */
export const AUTO_REVIEW_QUEUE_LIMIT = 10;

export function autoReviewEnabled(env: Record<string, string | undefined> = process.env) {
  return !["off", "0", "false", "no"].includes(String(env.ZADARMA_AUTO_REVIEW ?? "").trim().toLowerCase());
}

export function autoReviewSince(now: Date) {
  return new Date(now.getTime() - AUTO_REVIEW_MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
}

type Candidate = { pbx_call_id: string; duration_seconds: number; is_recorded: boolean; analyzed_at: Date | string | null };

/** The next calls to review: recorded, long enough, not reviewed, not given up on; oldest first. */
export function pickAutoReviewCalls(calls: Candidate[], attempts: Map<string, number>, batch = AUTO_REVIEW_BATCH) {
  return calls
    .filter((call) => call.is_recorded && !call.analyzed_at && call.duration_seconds >= AUTO_REVIEW_MIN_SECONDS)
    .filter((call) => (attempts.get(call.pbx_call_id) ?? 0) < AUTO_REVIEW_MAX_ATTEMPTS)
    .slice(0, batch)
    .map((call) => call.pbx_call_id);
}

/** Calls the cycle has given up on: the query leaves them out, so they never hide newer calls. */
export function exhaustedAutoReviewIds(attempts: Map<string, number>) {
  return [...attempts.entries()].filter(([, count]) => count >= AUTO_REVIEW_MAX_ATTEMPTS).map(([id]) => id);
}

/** Errors that no retry fixes until someone changes the server: the cycle pauses instead of trying every call. */
export function autoReviewBlocked(code: string) {
  return code === "analysis_not_configured" || code === "zadarma_not_configured";
}
