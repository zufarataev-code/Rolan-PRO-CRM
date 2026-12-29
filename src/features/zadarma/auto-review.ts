import { CallAnalysisError, analyzeZadarmaCall } from "@/features/zadarma/call-analysis";
import { loadCallTranscriptionChoice } from "@/features/zadarma/cloud-transcription";
import { normalizeAnalysisTags } from "@/features/zadarma/call-analysis-core";
import { AUTO_REVIEW_BATCH, AUTO_REVIEW_MIN_SECONDS, AUTO_REVIEW_QUEUE_LIMIT, autoReviewBlocked, autoReviewEnabled, autoReviewSince, exhaustedAutoReviewIds, pickAutoReviewCalls } from "@/features/zadarma/auto-review-core";
import { getZadarmaConfig } from "@/features/zadarma/service";
import { transcriberHasHeadroom, waitsForNight } from "@/features/zadarma/local-transcription";
import { isTeamCall, teamPhoneKeys } from "@/features/zadarma/team-phones-core";
import { prisma } from "@/lib/db";

const attempts = new Map<string, number>();
/** Calls inside the team, left out for good: no paid review, no lesson for the bot. */
const teamCalls = new Set<string>();
let running = false;
let pausedUntil = 0;

/**
 * One pass: the newest recorded calls without a review get one, through the same path as the owner's
 * «Расшифровать» (speech-to-text of the Zadarma recording, then the Russian review), stored on the call.
 */
export async function runAutoCallReviewCycle(now = new Date()) {
  if (running || Date.now() < pausedUntil || !autoReviewEnabled() || !getZadarmaConfig().ready) return;
  // Local Whisper stays off the CRM during the work day. Cloud transcription can review calls at once.
  const transcription = await loadCallTranscriptionChoice();
  if (transcription.provider === "local" && (waitsForNight(AUTO_REVIEW_MIN_SECONDS, now) || !(await transcriberHasHeadroom()))) return;
  running = true;
  try {
    // Short calls and calls given up on are filtered in the query, before the limit, so they can't block newer ones.
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const teamKeys = teamPhoneKeys(workspace?.payload ?? null);
    const exhausted = [...exhaustedAutoReviewIds(attempts), ...teamCalls];
    const found = await prisma.zadarmaCall.findMany({
      where: {
        is_recorded: true,
        analyzed_at: null,
        started_at: { gte: autoReviewSince(now) },
        ended_at: { not: null },
        duration_seconds: { gte: AUTO_REVIEW_MIN_SECONDS },
        ...(exhausted.length ? { pbx_call_id: { notIn: exhausted } } : {}),
        ...(teamKeys.size ? { NOT: { OR: [...teamKeys].map((key) => ({ phone_number: { endsWith: key } })) } } : {}),
      },
      orderBy: { started_at: "asc" },
      take: 50,
      select: { pbx_call_id: true, phone_number: true, duration_seconds: true, is_recorded: true, analyzed_at: true },
    });
    // An internal number can't be filtered in the query; such calls are set aside here and left out next time.
    const calls = found.filter((call) => {
      if (!isTeamCall(call, teamKeys)) return true;
      if (teamCalls.size > 5000) teamCalls.clear();
      teamCalls.add(call.pbx_call_id);
      return false;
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
